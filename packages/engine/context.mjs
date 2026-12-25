import { createHash } from 'node:crypto';

const directCommand = /^\/(?:list|read|write|search|sum|compare|help|remember|word|excel|slides)\b/i;
export function isLocalTask({ model, text }) {
  return model === 'local' || (!model.startsWith('book:') && directCommand.test(text));
}

// Keep previous prompts and attachment handles bound to the connection that saw them.
export function historyScope(input, settings, bookIdentity) {
  if (isLocalTask(input)) return 'local';
  const source = input.model.startsWith('book:')
    ? [input.model, settings.meibookUrl, bookIdentity ?? settings.employeeId, settings.researchTopic]
    : ['model', settings.baseUrl];
  return createHash('sha256').update(JSON.stringify(source)).digest('hex');
}

export function attachmentPath({ id, name }) {
  return 'attachment/' + id + '/' + name;
}

export function previousTurns(history, references, budget = 48000) {
  const turns = [];
  // The server saves each user/assistant pair in a single transaction.
  for (let i = history.length - 1; i > 0 && turns.length < 25; i -= 2) {
    const answer = history[i],
      prompt = history[i - 1];
    if (answer.role !== 'assistant' || prompt.role !== 'user' || answer.meta.status !== 'done') continue;
    const files = prompt.meta.attachments ?? [];
    const links = files.map(attachmentPath);
    const artifacts = answer.meta.artifacts?.map((file) => file.path) ?? [];
    const clarifications = answer.meta.clarifications ?? [];
    const question =
      prompt.content +
      (links.length ? '\nRead-only attachments: ' + JSON.stringify(links) : '') +
      (clarifications.length ? '\nTask clarifications: ' + JSON.stringify(clarifications) : '');
    const result = answer.content + (artifacts.length ? '\nFiles: ' + JSON.stringify(artifacts) : '');
    const size = question.length + result.length;
    if (size > budget) break;
    budget -= size;
    for (const file of files) {
      const path = attachmentPath(file);
      if (!references.has(path)) references.set(path, file);
    }
    turns.unshift([
      { role: 'user', content: question },
      { role: 'assistant', content: result },
    ]);
  }
  return turns.flat();
}

function contentSize(content) {
  if (typeof content === 'string') return content.length;
  return content.reduce((n, part) => n + (part.type === 'text' ? part.text.length : 2000), 0);
}

export function compactContext(messages, currentUser, budget = 90000) {
  const size = (message) =>
    contentSize(message.content) + (message.tool_calls ? JSON.stringify(message.tool_calls).length : 0);
  let length = messages.reduce((total, message) => total + size(message), 0);
  while (length > budget && messages[1] !== currentUser && messages[2]?.role === 'assistant') {
    length -= size(messages[1]) + size(messages[2]);
    messages.splice(1, 2);
  }
  // Preserve tool call IDs and their replies as a unit, including the latest full result.
  for (const message of messages.slice(0, -1)) {
    if (length <= budget) break;
    if (message.role === 'tool' && message.content.length > 1200) {
      const excerpt =
        message.content.slice(0, 1000) + '\n[Earlier result shortened. Request a smaller range.]';
      length -= message.content.length - excerpt.length;
      message.content = excerpt;
    }
  }
}
