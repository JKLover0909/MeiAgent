import { z } from 'zod';
import { createHash } from 'node:crypto';
import { requireThat, AppError } from '../../../packages/protocol/errors.mjs';
import { endpoint, getJSON } from '../../../packages/protocol/http.mjs';
import { signInMeibook } from '../../../packages/integrations/meibook-account.mjs';

const string = z.string().trim();
const modelId = string
  .min(1)
  .max(180)
  .refine((id) => id !== 'local' && !id.startsWith('book:'), 'This model ID is reserved');
const options = z
  .object({
    language: z.enum(['vi', 'en', 'ja']),
    theme: z.enum(['light', 'dark', 'system']),
    name: string.max(80),
    instructions: string.max(5000),
    memory: z.boolean(),
    baseUrl: string.max(512),
    models: z.array(modelId).max(40),
    meibookUrl: string.max(512),
    meibookAuth: z.enum(['direct', 'password']),
    employeeId: string.max(32),
    researchTopic: string.max(100),
    reasoning: z.enum(['default', 'none', 'low', 'medium', 'high']),
    fontSize: z.number().int().min(13).max(21),
    commands: z.boolean(),
    mcp: z.boolean(),
    sendImages: z.boolean(),
    notify: z.boolean(),
    feedbackUrl: string.max(512),
    autoUpdates: z.boolean(),
  })
  .strict();
export class Settings {
  #book = null;
  #closing = new AbortController();
  #expiry;
  constructor(store, { vault, env = process.env } = {}) {
    this.store = store;
    this.vault = vault;
    this.env = env;
    this.gateway = env.MEIAGENT_AUTH_URL ? endpoint(env.MEIAGENT_AUTH_URL) : '';
    const owner = store.get('profileOwner', null);
    requireThat(
      !owner || owner.gateway === this.gateway,
      'Use a separate profile for a different sign-in service',
    );
    this.defaults = {
      language: 'vi',
      theme: 'system',
      name: '',
      instructions: '',
      memory: true,
      baseUrl: env.MEIAGENT_BASE_URL ? endpoint(env.MEIAGENT_BASE_URL) : '',
      models: (env.MEIAGENT_MODELS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      meibookUrl: env.MEIAGENT_MEIBOOK_URL ? endpoint(env.MEIAGENT_MEIBOOK_URL) : '',
      meibookAuth: 'direct',
      employeeId: '',
      researchTopic: 'all',
      reasoning: 'default',
      fontSize: 15,
      commands: false,
      mcp: false,
      sendImages: true,
      notify: false,
      feedbackUrl: '',
      autoUpdates: false,
    };
    this.current = { ...this.defaults, ...store.get('preferences', {}) };
    if (this.gateway) {
      this.current.baseUrl = this.defaults.baseUrl || this.gateway + '/v1';
      this.current.models = this.defaults.models;
    }
    this.secret =
      vault?.get(this.gateway ? 'auth:' + this.gateway : 'model:' + this.current.baseUrl) || '';
    this.account = null;
    this.pending = null;
  }
  key() {
    if (this.gateway) return this.account ? this.secret : '';
    if (this.secret) return this.secret;
    return this.current.baseUrl === this.defaults.baseUrl ? this.env.MEIAGENT_API_KEY || '' : '';
  }
  get unlocked() {
    return !this.gateway || Boolean(this.account);
  }
  credentials() {
    requireThat(this.unlocked, 'Sign in first', 401);
    const { baseUrl, models, reasoning } = this.current;
    requireThat(baseUrl, 'Set up an AI connection in Settings');
    return { baseUrl, models, reasoning, key: this.key() };
  }
  trial({ baseUrl, apiKey }) {
    if (this.gateway || baseUrl === undefined) return this.credentials();
    const url = endpoint(string.min(1).max(512).parse(baseUrl));
    const key =
      apiKey !== undefined
        ? string.max(8000).parse(apiKey)
        : url === this.current.baseUrl
          ? this.key()
          : '';
    return { baseUrl: url, key };
  }
  view() {
    return {
      ...this.current,
      hasKey: Boolean(this.key()),
      encryptedStorage: Boolean(this.vault),
      authRequired: Boolean(this.gateway),
      account: this.account,
      meibookAccount: this.#book?.email ?? null,
    };
  }
  async save(changes) {
    if (!changes?.meibookLogin) return this.update(changes);
    const { meibookLogin, ...rest } = changes;
    const { meibookUrl, meibookAuth } = { ...this.current, ...rest };
    requireThat(!this.#book && meibookAuth === 'password', 'Select Meibook password sign-in');
    const account = await signInMeibook(meibookUrl, meibookLogin, this.#closing.signal);
    try {
      this.#closing.signal.throwIfAborted();
      requireThat(this.unlocked, 'Sign in to MeiAgent again', 401);
      this.update({ ...rest, employeeId: '' });
      this.#book = account;
      return this.view();
    } catch (error) {
      await account.logout();
      throw error;
    }
  }
  bookIdentity() {
    return this.#book ? [this.#book.email, this.#book.employeeId] : null;
  }
  async bookAccess(signal) {
    const { meibookUrl, employeeId, meibookAuth } = this.current;
    if (meibookAuth === 'direct') return { employeeId };
    const account = this.#book;
    requireThat(account, 'Sign in to Meibook in Settings', 401);
    try {
      const headers = await account.authorize(meibookUrl, signal);
      return { employeeId: account.employeeId, headers };
    } catch (error) {
      if (error.status === 401 && this.#book === account) this.#book = null;
      throw error;
    }
  }
  async bookLogout() {
    const account = this.#book;
    this.#book = null;
    return account ? account.logout() : { ok: true };
  }
  async close() {
    this.#closing.abort();
    clearTimeout(this.#expiry);
    await this.bookLogout();
  }
  update(changes) {
    requireThat(changes && typeof changes === 'object' && !Array.isArray(changes), 'Invalid settings');
    const { apiKey, ...rest } = changes;
    const next = options.parse({ ...this.current, ...rest });
    if (this.gateway)
      requireThat(
        apiKey === undefined &&
          next.baseUrl === this.current.baseUrl &&
          JSON.stringify(next.models) === JSON.stringify(this.current.models),
        'This connection is managed',
      );
    for (const key of ['baseUrl', 'meibookUrl', 'feedbackUrl'])
      if (next[key]) next[key] = endpoint(next[key]);
    if (this.#book)
      requireThat(
        next.meibookUrl === this.current.meibookUrl && next.meibookAuth === 'password',
        'Sign out of Meibook before changing this connection',
        409,
      );
    if (next.meibookAuth === 'password') next.employeeId = '';
    next.models = [...new Set(next.models)];
    if (apiKey !== undefined) string.max(8000).parse(apiKey);
    const changedHost = next.baseUrl !== this.current.baseUrl;
    if (!this.gateway && (changedHost || apiKey !== undefined)) {
      const secret = apiKey?.trim() || '';
      if (secret) {
        requireThat(next.baseUrl, 'Set a model URL first');
        this.vault?.set('model:' + next.baseUrl, secret);
      } else this.vault?.remove('model:' + next.baseUrl);
      if (changedHost) this.vault?.remove('model:' + this.current.baseUrl);
      this.secret = secret;
    }
    this.current = this.store.set('preferences', next);
    return this.view();
  }
  checkOwner(email, bind = false) {
    const identity = createHash('sha256').update(z.email().parse(email).toLowerCase()).digest('hex');
    const owner = this.store.get('profileOwner', null);
    requireThat(
      !owner || owner.identity === identity,
      'This profile belongs to another account. Use a separate profile.',
      403,
    );
    if (bind && !owner) this.store.set('profileOwner', { identity, gateway: this.gateway });
  }
  acceptAccount(me, token) {
    this.#closing.signal.throwIfAborted();
    const allowed = me.models === undefined ? undefined : z.array(modelId).max(40).parse(me.models);
    const selected = this.defaults.models;
    const list =
      allowed && selected.length ? selected.filter((id) => allowed.includes(id)) : (allowed ?? selected);
    const expires = me.expiresAt;
    if (expires !== undefined)
      requireThat(Number.isSafeInteger(expires) && expires > Date.now(), 'Sign in again', 401);
    this.checkOwner(me.email, true);
    if (token) {
      this.vault?.set('auth:' + this.gateway, token);
      this.secret = token;
    }
    this.account = me.email;
    this.current.models = list;
    this.pending = null;
    clearTimeout(this.#expiry);
    if (expires) {
      const check = () => {
        const remaining = expires - Date.now();
        if (remaining <= 0) return this.expireAccount();
        this.#expiry = setTimeout(check, Math.min(remaining, 2147483647));
        this.#expiry.unref();
      };
      check();
    }
  }
  expireAccount() {
    if (!this.account) return;
    this.clearLogin();
    this.onExpire?.();
  }
  async resume() {
    if (!this.gateway || !this.secret) return;
    try {
      const me = await getJSON(this.gateway + '/auth/me', { token: this.secret, timeout: 7000 });
      this.acceptAccount(me);
    } catch (error) {
      if (error.status === 401) this.clearLogin();
    }
  }
  async requestLogin(email) {
    requireThat(this.gateway && !this.account, 'Sign-in is unavailable');
    z.email().max(254).parse(email);
    this.checkOwner(email);
    const now = Date.now();
    requireThat(!this.pending || now >= this.pending.retry, 'Wait before requesting another code', 429);
    const reply = await getJSON(this.gateway + '/auth/request', {
      body: { email, device: 'MeiAgent' },
      timeout: 12000,
    });
    requireThat(typeof reply.nonce === 'string' && reply.nonce, 'Unable to request a code');
    const seconds = Math.min(600, Math.max(1, Number(reply.resend_after) || 60));
    this.pending = { email, nonce: reply.nonce, retry: now + seconds * 1000, expires: now + 600000 };
    return { seconds };
  }
  async verifyLogin(code) {
    requireThat(
      this.gateway && !this.account && this.pending && this.pending.expires > Date.now(),
      'Request a new code',
    );
    requireThat(typeof code === 'string' && /^\d{6}$/.test(code), 'Enter the six-digit code');
    const { email, nonce } = this.pending;
    const reply = await getJSON(this.gateway + '/auth/verify', {
      body: { email, nonce, code, device: 'MeiAgent' },
      timeout: 12000,
    });
    if (typeof reply.token !== 'string' || !reply.token) throw new AppError('Invalid code', 401);
    const me = await getJSON(this.gateway + '/auth/me', { token: reply.token, timeout: 7000 });
    requireThat(me.email?.toLowerCase() === email.toLowerCase(), 'Account check failed', 401);
    requireThat(this.pending?.nonce === nonce && !this.account, 'Request a new code');
    this.acceptAccount(me, reply.token);
    return { ok: true };
  }
  clearLogin() {
    clearTimeout(this.#expiry);
    this.secret = '';
    this.pending = null;
    this.account = null;
    this.vault?.remove(this.gateway ? 'auth:' + this.gateway : 'model:' + this.current.baseUrl);
  }
  async logout() {
    const token = this.secret;
    this.clearLogin();
    await this.bookLogout();
    if (this.gateway && token) {
      try {
        await getJSON(this.gateway + '/auth/logout', { token, body: {}, timeout: 5000 });
      } catch {
        return { local: true };
      }
    }
    return { ok: true };
  }
}
