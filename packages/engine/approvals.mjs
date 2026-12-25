import { randomUUID } from 'node:crypto';
import { requireThat, AppError } from '../protocol/errors.mjs';
import { isActive } from '../workspace/files.mjs';

export class Approvals {
  #pending = new Map();
  #accepted = new Set();

  async decide(ctx, action) {
    ctx.signal.throwIfAborted();
    const risky =
      ['trash', 'command', 'connect', 'memory', 'skill', 'mcp'].includes(action.kind) ||
      (action.path && isActive(action.path)) ||
      (action.destination && isActive(action.destination));
    if (ctx.mode === 'read') throw new AppError('Read-only mode', 403, 'read_only');
    const automatic = ctx.mode === 'auto' || this.#accepted.has(ctx.thread.id);
    if (automatic && !risky) return 'allow';
    const id = randomUUID();
    const request = {
      ...action,
      id,
      thread: ctx.thread.id,
      remember: !risky,
      allowCopy: action.kind === 'edit',
    };
    const decision = await new Promise((resolve, reject) => {
      const abort = () => finish({ choice: 'deny' });
      const timer = setTimeout(abort, 5 * 60 * 1000);
      const finish = (reply) => {
        clearTimeout(timer);
        this.#pending.delete(id);
        ctx.signal.removeEventListener('abort', abort);
        resolve(reply);
      };
      this.#pending.set(id, { request, finish });
      ctx.signal.addEventListener('abort', abort, { once: true });
      try {
        ctx.emit({ type: 'approval', request });
      } catch (error) {
        reject(error);
        abort();
      }
    });
    ctx.signal.throwIfAborted();
    ctx.emit({ type: 'decision', id, choice: decision.choice });
    if (decision.choice === 'deny')
      throw new AppError(decision.reason || 'Permission declined', 403, 'declined');
    if (decision.choice === 'thread') this.#accepted.add(ctx.thread.id);
    return decision.choice;
  }
  reply({ id, thread, choice, reason }) {
    const pending = this.#pending.get(id);
    requireThat(
      pending?.request.thread === thread && typeof thread === 'string',
      'This request expired',
      409,
    );
    const decisions = ['allow', 'deny'];
    if (pending.request.remember) decisions.push('thread');
    if (pending.request.allowCopy) decisions.push('copy');
    requireThat(decisions.includes(choice), 'Unknown permission choice');
    pending.finish({ choice, reason: typeof reason === 'string' ? reason.slice(0, 500) : undefined });
    return { ok: true };
  }
  revoke(thread) {
    this.#accepted.delete(thread);
    this.cancelPending(thread);
  }
  cancelPending(thread) {
    for (const item of this.#pending.values())
      if (item.request.thread === thread) item.finish({ choice: 'deny' });
  }
  clear() {
    this.#accepted.clear();
    for (const item of this.#pending.values()) item.finish({ choice: 'deny' });
  }
  pending(thread) {
    return Array.from(this.#pending.values()).find((item) => item.request.thread === thread)?.request;
  }
}
