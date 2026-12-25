import { AppError, requireThat } from './errors.mjs';

export async function decode(req, limit = 2000000) {
  requireThat(req.headers['content-type']?.split(';')[0] === 'application/json', 'Expected JSON', 415);
  let size = 0;
  const chunks = [];
  for await (const part of req) {
    size += part.length;
    requireThat(size <= limit, 'Payload is too large', 413);
    chunks.push(part);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw new AppError('Invalid JSON');
  }
}

export function endpoint(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new AppError('Enter a valid service URL');
  }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  requireThat(
    url.protocol === 'https:' ||
      (url.protocol === 'http:' && (local || process.env.MEIAGENT_ALLOW_HTTP === '1')),
    'Use HTTPS or a loopback address',
  );
  requireThat(
    !url.username && !url.password && !url.hash && !url.search,
    'Use a service URL without keys or parameters',
  );
  return url.href.replace(/\/+$/, '');
}

export async function request(
  url,
  { token, body, signal, timeout = 120000, accept = 'application/json', headers = {} } = {},
) {
  const timeoutSignal = AbortSignal.timeout(timeout);
  const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  let response;
  try {
    response = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      redirect: 'error',
      signal: combined,
      headers: {
        Accept: accept,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    combined.throwIfAborted();
    throw new AppError(
      'Cannot reach the configured service. Check the connection and URL.',
      502,
      'connection',
    );
  }
  if (!response.ok) {
    await response.body?.cancel();
    if ([401, 403].includes(response.status))
      throw new AppError('Check your account or API key.', 401, 'credentials');
    if (response.status === 429) throw new AppError('Too many requests. Try again shortly.', 429, 'busy');
    throw new AppError('Service returned HTTP ' + response.status, 502, 'upstream');
  }
  return response;
}

export async function readBody(response, limit = 2 * 1024 * 1024) {
  const parts = [];
  let length = 0;
  for await (const part of response.body) {
    length += part.length;
    requireThat(length <= limit, 'Response exceeds the size limit', 413);
    parts.push(part);
  }
  return Buffer.concat(parts);
}
export async function getJSON(url, options) {
  const bytes = await readBody(await request(url, options));
  try {
    return JSON.parse(bytes.toString());
  } catch {
    throw new AppError('Invalid JSON from service', 502);
  }
}

export async function* eventStream(response) {
  const decoder = new TextDecoder('utf-8');
  let buffer = '',
    size = 0,
    lines = [];
  function decode() {
    const data = lines.join('\n');
    lines = [];
    if (data === '[DONE]') return { done: true };
    if (!data) return;
    try {
      return { value: JSON.parse(data) };
    } catch {
      throw new AppError('Unexpected streaming response', 502, 'stream');
    }
  }
  for await (const chunk of response.body) {
    size += chunk.length;
    requireThat(size <= 12 * 1024 * 1024, 'Response exceeds the stream limit');
    buffer += decoder.decode(chunk, { stream: true });
    let pos;
    while ((pos = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, pos).replace(/\r$/, '');
      buffer = buffer.slice(pos + 1);
      if (line.startsWith('data:')) lines.push(line.slice(5).trimStart());
      else if (line === '') {
        const parsed = decode();
        if (parsed?.done) {
          yield { done: true };
          return;
        }
        if (parsed) yield parsed;
      }
    }
  }
  buffer += decoder.decode();
  if (buffer.startsWith('data:')) lines.push(buffer.slice(5).trim());
  const parsed = decode();
  if (parsed) yield parsed;
}
