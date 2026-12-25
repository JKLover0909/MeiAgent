import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Workspace } from '../../../packages/workspace/files.mjs';
import { requireThat, publicError } from '../../../packages/protocol/errors.mjs';
import { Approvals } from '../../../packages/engine/approvals.mjs';
import { runAgent } from '../../../packages/engine/agent.mjs';
import { historyScope, attachmentPath } from '../../../packages/engine/context.mjs';

const request = z
  .object({
    thread: z.uuid(),
    text: z.string().trim().min(1).max(48000),
    model: z.string().min(1).max(200),
    mode: z.enum(['ask', 'auto', 'read']).default('ask'),
    attachments: z.array(z.uuid()).max(8).default([]),
    skillId: z.string().max(80).optional(),
    interrupt: z.boolean().optional(),
    id: z.uuid().optional(),
  })
  .strict();

function record(message, event) {
  const meta = message.meta;
  switch (event.type) {
    case 'text':
      message.content += event.text;
      break;
    case 'step': {
      if (event.status === 'running') meta.steps.push(event);
      else {
        const step = meta.steps.findLast((step) => step.name === event.name && step.status === 'running');
        if (step) step.status = event.status;
      }
      break;
    }
    case 'artifact':
      meta.artifacts.push(event.artifact);
      break;
    case 'source':
      if (
        meta.sources.length < 80 &&
        !meta.sources.some(
          (s) =>
            s.label === event.source.label &&
            s.location === event.source.location &&
            s.bookPage === event.source.bookPage &&
            s.bookReport === event.source.bookReport &&
            s.attachmentId === event.source.attachmentId,
        )
      )
        meta.sources.push(event.source);
      break;
    case 'calculation':
      meta.reports.push(event.report);
      break;
    case 'clarification':
      (meta.clarifications ??= []).push(event.item);
      break;
    case 'skill':
      meta.skill = event.name;
      break;
    case 'notice':
      if (event.confidence) meta.confidence = event.confidence;
      if (meta.notices.length < 40) meta.notices.push(event.text);
      break;
  }
}

export class Runs {
  #jobs = new Map();
  #approvals = new Approvals();
  #closing = false;
  #cursor = 0;
  constructor({ db, settings, broadcast, commands = [] }) {
    this.db = db;
    this.settings = settings;
    this.broadcast = (event) => broadcast({ ...event, cursor: ++this.#cursor });
    this.commands = commands;
  }
  get active() {
    return [...this.#jobs.keys()];
  }
  working(thread) {
    return this.#jobs.has(thread);
  }
  snapshot(id) {
    const job = this.#jobs.get(id);
    const messages = this.db.messages(id);
    if (job?.message) {
      const index = messages.findIndex((m) => m.id === job.message.id);
      if (index !== -1) messages[index] = job.message;
    }
    const thread = this.db.thread(id);
    const draftFiles = (thread.composer?.attachments || []).map((fileId) =>
      this.db.attachmentInfo(id, fileId),
    );
    return {
      thread,
      draftFiles,
      messages,
      running: !!job,
      cursor: this.#cursor,
      approval: this.#approvals.pending(id),
      queue: this.db.queue(id),
      sequence: job?.sequence ?? 0,
    };
  }
  reply(input) {
    return this.#approvals.reply(input);
  }
  revoke(id) {
    this.#approvals.revoke(id);
  }
  send(input) {
    const payload = request.parse(input);
    const thread = this.db.thread(payload.thread);
    requireThat(!this.#closing && !thread.archived, 'This conversation is inactive', 409);
    payload.id ??= randomUUID();
    if (this.db.hasRequest(payload.id)) return { id: payload.id, repeated: true };
    for (const id of payload.attachments) this.db.attachmentInfo(thread.id, id);
    const waiting = this.db.queue(thread.id).filter((item) => !item.review);
    requireThat(waiting.length < 12, 'Please wait for earlier messages to finish');
    this.db.enqueue(payload);
    const current = this.#jobs.get(thread.id);
    if (current) {
      if (payload.interrupt) current.controller.abort();
      else this.#approvals.cancelPending(thread.id);
      this.#notifyQueue(thread.id);
    } else this.#advance(thread.id);
    return { id: payload.id, queued: !!current };
  }
  #notifyQueue(thread) {
    const queue = this.db.queue(thread);
    this.broadcast({ thread, type: 'queue', queue });
    return queue;
  }
  dequeue(thread, id) {
    this.db.dequeue(thread, id);
    return this.#notifyQueue(thread);
  }
  restoreDraft(thread, id) {
    requireThat(!this.working(thread), 'Stop this task first', 409);
    const draft = this.db.restoreDraft(thread, id);
    this.#notifyQueue(thread);
    return draft;
  }
  stop(id) {
    this.db.clearQueue(id);
    this.#notifyQueue(id);
    this.#jobs.get(id)?.controller.abort();
    this.#approvals.revoke(id);
    return { ok: true };
  }
  async stopAll() {
    this.db.pauseQueue();
    this.#approvals.clear();
    const jobs = [...this.#jobs.values()];
    for (const job of jobs) job.controller.abort();
    await Promise.allSettled(jobs.map((j) => j.done));
  }
  async close() {
    this.#closing = true;
    await this.stopAll();
  }

  #advance(id) {
    if (this.#closing) return;
    const payload = this.db.queue(id).find((item) => !item.review);
    if (!payload) return;
    const job = { controller: new AbortController(), sequence: 0 };
    this.#jobs.set(id, job);
    job.done = this.#work(job, payload)
      .catch((error) => {
        this.db.pauseQueue(id);
        this.#notifyQueue(id);
        this.broadcast({ thread: id, type: 'error', error: publicError(error) });
      })
      .finally(() => {
        this.#jobs.delete(id);
        this.broadcast({ thread: id, type: 'settled' });
        this.#advance(id);
      });
  }

  async #work(job, payload) {
    const id = payload.thread;
    const thread = this.db.thread(id);
    const settings = this.settings.current;
    const scope = historyScope(payload, settings, this.settings.bookIdentity());
    const history = this.db.messages(id).filter((message) => message.meta.scope === scope);
    const space = new Workspace(this.db, thread.workspace);
    const attachments = payload.attachments.map((fileId) => {
      const { name, bytes } = this.db.attachment(id, fileId);
      return { id: fileId, name, bytes, virtualPath: attachmentPath({ id: fileId, name }) };
    });
    const title = thread.title || payload.text.split('\n')[0].slice(0, 82);
    const { model, mode } = payload;
    const meta = {
      scope,
      model,
      mode,
      status: 'working',
      steps: [],
      sources: [],
      reports: [],
      artifacts: [],
      notices: [],
    };
    const inputFiles = attachments.map(({ id, name }) => ({ id, name }));
    const userMeta = {
      scope,
      model,
      mode,
      attachments: inputFiles,
      request: payload.id,
      skill: payload.skillId,
    };
    const { user, answer } = this.db.transaction(() => {
      this.db.dequeue(id, payload.id);
      this.db.updateThread(id, { title });
      const user = this.db.addMessage(id, 'user', payload.text, userMeta);
      const answer = this.db.addMessage(id, 'assistant', '', meta);
      return { user, answer };
    });
    job.message = answer;
    const emit = (event) => {
      record(answer, event);
      this.broadcast({ ...event, thread: id, answerId: answer.id, seq: ++job.sequence });
    };
    emit({ type: 'begin', user, answer, title, queue: this.db.queue(id) });
    const periodic = setInterval(() => this.db.updateMessage(answer.id, answer.content, meta), 2000);
    try {
      const ctx = {
        scope,
        references: new Map(attachments.map((file) => [file.virtualPath, file])),
        db: this.db,
        settings,
        thread,
        space,
        mode,
        attachments,
        signal: job.controller.signal,
        approvals: this.#approvals,
        commands: this.commands,
        emit,
      };
      if (model.startsWith('book:')) ctx.book = await this.settings.bookAccess(ctx.signal);
      else if (model !== 'local') ctx.connection = this.settings.credentials();
      const result = await runAgent(ctx, { ...payload, history });
      if (model.startsWith('book:')) meta.includeInContext = result.includeInContext;
      job.controller.signal.throwIfAborted();
      meta.status = 'done';
    } catch (error) {
      if (error.code === 'credentials' && !model.startsWith('book:') && model !== 'local')
        this.settings.expireAccount();
      if (job.controller.signal.aborted) meta.status = 'stopped';
      else {
        meta.status = error.code === 'declined' ? 'declined' : 'error';
        meta.error = publicError(error);
      }
    } finally {
      clearInterval(periodic);
      meta.elapsed = Date.now() - answer.created;
      for (const step of meta.steps) if (step.status === 'running') step.status = 'stopped';
      this.db.updateMessage(answer.id, answer.content, meta);
      emit({ type: 'finish', answer });
    }
  }
}
