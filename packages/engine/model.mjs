import { randomUUID } from 'node:crypto';
import { AppError, requireThat } from '../protocol/errors.mjs';
import { request, getJSON, eventStream, endpoint, readBody } from '../protocol/http.mjs';

export async function listModels({ baseUrl, key }, signal) {
  const json = await getJSON(endpoint(baseUrl) + '/models', { token: key, signal, timeout: 15000 });
  requireThat(Array.isArray(json.data), 'Service returned no model list');
  return json.data
    .map((item) => item?.id)
    .filter((id) => typeof id === 'string' && id.length > 0 && id.length < 200)
    .slice(0, 200);
}

export async function complete({
  baseUrl,
  key,
  model,
  messages,
  tools = [],
  signal,
  onText,
  reasoning = 'default',
}) {
  const body = { model, messages, stream: true };
  if (tools.length) body.tools = tools;
  if (reasoning !== 'default') body.reasoning_effort = reasoning;
  const response = await request(endpoint(baseUrl) + '/chat/completions', {
    body,
    token: key,
    signal,
    accept: 'text/event-stream',
    timeout: 240000,
  });
  let content = '',
    done = false,
    finish = null;
  const calls = new Map();
  function accept(event) {
    requireThat(!event.error, 'Model returned an error', 502, 'model');
    const choice = event.choices?.[0];
    if (!choice) return;
    const delta = choice.delta ?? choice.message ?? {};
    if (typeof delta.content === 'string' && delta.content) {
      content += delta.content;
      requireThat(content.length < 500000, 'The reply is too long');
      onText(delta.content);
    }
    for (const [i, part] of (delta.tool_calls || []).entries()) {
      const index = part.index ?? i;
      requireThat(Number.isInteger(index) && index >= 0 && index < 24, 'Too many tool calls');
      const call = calls.get(index) ?? {
        id: '',
        type: 'function',
        function: { name: '', arguments: '' },
      };
      if (part.id) call.id = part.id;
      if (part.function?.name) call.function.name += part.function.name;
      if (part.function?.arguments) call.function.arguments += part.function.arguments;
      requireThat(call.function.arguments.length < 800000, 'Tool input is too large');
      calls.set(index, call);
    }
    if (choice.finish_reason) finish = choice.finish_reason;
  }
  if (response.headers.get('content-type')?.includes('application/json')) {
    accept(JSON.parse((await readBody(response)).toString()));
    done = true;
  } else {
    for await (const event of eventStream(response)) {
      if (event.done) done = true;
      else accept(event.value);
    }
  }
  requireThat(done || finish, 'Model stream ended before completion', 502, 'incomplete');
  requireThat(
    !['length', 'content_filter'].includes(finish),
    'The model stopped before completing the answer',
    502,
    'incomplete',
  );
  requireThat(content.trim() || calls.size, 'Empty model response', 502, 'empty');
  const ordered = Array.from(calls)
    .sort(([a], [b]) => a - b)
    .map(([, call]) => ({
      ...call,
      id: call.id || 'call_' + randomUUID(),
    }));
  requireThat(
    new Set(ordered.map((call) => call.id)).size === ordered.length,
    'Invalid tool call identifiers',
  );
  return { role: 'assistant', content, ...(ordered.length ? { tool_calls: ordered } : {}) };
}
