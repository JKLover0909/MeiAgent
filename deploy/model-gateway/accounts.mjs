import { randomBytes, randomInt, createHash, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { AppError, requireThat } from '../../packages/protocol/errors.mjs';

const address = z.string().trim().toLowerCase().pipe(z.email().max(254));
const verification = z.object({
  email: address,
  nonce: z.string().min(1).max(100),
  code: z.string().regex(/^\d{6}$/),
});
const secret = () => randomBytes(32).toString('base64url');
const digest = (value) => createHash('sha256').update(value).digest('hex');

export function accounts({ emails, database, sendCode, now = Date.now }) {
  const allowed = new Set(z.array(address).min(1).parse(emails));
  const db = new DatabaseSync(database);
  db.exec(`
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      expires INTEGER NOT NULL
    ) STRICT;
  `);
  const insert = db.prepare('INSERT INTO sessions (digest,email,expires) VALUES (?,?,?)');
  const find = db.prepare('SELECT email,expires FROM sessions WHERE digest=?');
  const revoke = db.prepare('DELETE FROM sessions WHERE digest=?');
  const prune = db.prepare('DELETE FROM sessions WHERE expires<=?');
  const pending = new Map();
  const cooldowns = new Map();
  function clean() {
    const current = now();
    for (const [email, item] of pending) if (item.expires <= current) pending.delete(email);
    for (const [email, until] of cooldowns) if (until <= current) cooldowns.delete(email);
    prune.run(current);
  }
  clean();
  const cleanup = setInterval(clean, 60000);
  cleanup.unref();
  return {
    async request(input) {
      const email = address.parse(input?.email);
      const nonce = secret();
      const reply = { nonce, resend_after: 60 };
      if (!allowed.has(email)) return reply;
      const current = now();
      requireThat(
        (cooldowns.get(email) ?? 0) <= current,
        'Please wait before requesting another code',
        429,
      );
      const code = String(randomInt(1000000)).padStart(6, '0');
      const challenge = { nonce, code: Buffer.from(code), expires: current + 600000, attempts: 5 };
      cooldowns.set(email, current + 60000);
      pending.set(email, challenge);
      try {
        await sendCode(email, code);
        return reply;
      } catch {
        if (pending.get(email) === challenge) {
          pending.delete(email);
          cooldowns.delete(email);
        }
        throw new AppError('Email delivery unavailable', 503);
      }
    },
    verify(input) {
      const { email, nonce, code } = verification.parse(input);
      const challenge = pending.get(email);
      const current = now();
      requireThat(
        challenge && challenge.nonce === nonce && challenge.expires > current,
        'Request a new code',
        401,
      );
      challenge.attempts--;
      if (!timingSafeEqual(challenge.code, Buffer.from(code))) {
        if (!challenge.attempts) pending.delete(email);
        throw new AppError('Check your sign-in code', 401);
      }
      const token = secret();
      insert.run(digest(token), email, current + 7 * 86400000);
      pending.delete(email);
      return { token };
    },
    authenticate(header) {
      const match = /^Bearer ([\w-]{43})$/.exec(header || '');
      requireThat(match, 'Sign in first', 401);
      const hash = digest(match[1]);
      const session = find.get(hash);
      requireThat(session && allowed.has(session.email) && session.expires > now(), 'Sign in again', 401);
      return { email: session.email, expiresAt: session.expires, hash };
    },
    logout(hash) {
      revoke.run(hash);
      return { ok: true };
    },
    close() {
      clearInterval(cleanup);
      pending.clear();
      cooldowns.clear();
      db.close();
    },
  };
}
