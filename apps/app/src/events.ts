import type { Conversation, RunEvent } from './types';

export function applyEvent(current: Conversation, event: RunEvent): Conversation {
  if (current.thread.id !== event.thread) return current;
  if (event.cursor && event.cursor <= current.cursor) return current;
  if (event.cursor) current = { ...current, cursor: event.cursor };
  const { messages, thread } = current;
  const last = messages.at(-1);
  const sequence = event.seq ?? current.sequence;
  if (event.answerId === last?.id && event.seq && event.seq <= current.sequence) return current;
  if (event.type === 'begin') {
    if (last?.id === event.answer.id) return current;
    return {
      ...current,
      thread: { ...thread, title: event.title, draft: '' },
      messages: [...messages, event.user, event.answer],
      running: true,
      sequence,
      approval: undefined,
      status: '',
      queue: event.queue,
    };
  }
  if (event.type === 'queue') return { ...current, queue: event.queue };
  if (event.type === 'settled') return { ...current, running: false, approval: undefined, status: '' };
  if (!last || last.id !== event.answerId) return current;
  const msg = { ...last, meta: { ...last.meta } };
  const meta = msg.meta;
  const next = { ...current, sequence, messages: [...messages.slice(0, -1), msg] };
  switch (event.type) {
    case 'text':
      msg.content += event.text;
      next.status = '';
      break;
    case 'skill':
      meta.skill = event.name;
      break;
    case 'status':
      next.status = event.text;
      break;
    case 'approval':
      next.approval = event.request;
      break;
    case 'decision':
      next.approval = undefined;
      break;
    case 'clarification':
      meta.clarifications = [...(meta.clarifications || []), event.item];
      break;
    case 'artifact':
      meta.artifacts = [...(meta.artifacts || []), event.artifact];
      break;
    case 'source':
      if (
        (meta.sources?.length || 0) < 80 &&
        !meta.sources?.some(
          (item) =>
            item.label === event.source.label &&
            item.location === event.source.location &&
            item.bookPage === event.source.bookPage &&
            item.bookReport === event.source.bookReport &&
            item.attachmentId === event.source.attachmentId,
        )
      ) {
        meta.sources = [...(meta.sources || []), event.source];
      }
      break;
    case 'calculation':
      meta.reports = [...(meta.reports || []), event.report];
      break;
    case 'todos':
      next.thread = { ...thread, todos: event.items };
      break;
    case 'notice':
      meta.notices = [...(meta.notices || []), event.text];
      break;
    case 'step': {
      const steps = meta.steps || [];
      if (event.status === 'running') meta.steps = [...steps, event];
      else {
        const index = steps.findLastIndex(
          (step) => step.name === event.name && step.status === 'running',
        );
        meta.steps = steps.map((step, i) => (i === index ? { ...step, status: event.status } : step));
      }
      break;
    }
    case 'finish':
      next.messages = [...messages.slice(0, -1), event.answer];
      next.approval = undefined;
      next.status = '';
      break;
  }
  return next;
}
