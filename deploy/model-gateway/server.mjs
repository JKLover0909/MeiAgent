import { createServer } from 'node:http';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { endpoint, request, decode } from '../../packages/protocol/http.mjs';
import { requireThat, AppError, publicError } from '../../packages/protocol/errors.mjs';
import { accounts } from './accounts.mjs';

const models = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(180)
      .refine((id) => id !== 'local' && !id.startsWith('book:')),
  )
  .min(1)
  .max(40);
const completion = z
  .object({
    model: z.string(),
    messages: z.array(z.unknown()).min(1).max(500),
    tools: z.array(z.unknown()).max(128).optional(),
    stream: z.boolean().default(true),
    reasoning_effort: z.enum(['none', 'low', 'medium', 'high']).optional(),
  })
  .strict();

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

async function relay(req, res, { base, apiKey, permitted }) {
  const body = completion.parse(await decode(req, 88 * 1024 * 1024));
  requireThat(permitted.includes(body.model), 'Model is unavailable', 403);
  const controller = new AbortController();
  res.once('close', () => controller.abort());
  if (res.destroyed) return;
  const upstream = await request(base + '/chat/completions', {
    body,
    token: apiKey,
    signal: controller.signal,
    timeout: 240000,
    accept: body.stream ? 'text/event-stream' : 'application/json',
  }).catch((error) => {
    if (error.status === 401) throw new AppError('Model connection unavailable', 502);
    throw error;
  });
  const type = upstream.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  requireThat(
    upstream.body && ['application/json', 'text/event-stream'].includes(type),
    'Invalid model response',
    502,
  );
  res.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'X-Accel-Buffering': 'no' });
  await pipeline(upstream.body, res, { signal: controller.signal });
}

export async function startGateway({ upstream, apiKey, modelIds, port = 0, ...login }) {
  const base = endpoint(upstream);
  const permitted = [...new Set(models.parse(modelIds))];
  const users = accounts(login);
  const server = createServer({ requestTimeout: 60000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const route = req.method + ' ' + req.url;
      if (route === 'POST /auth/request')
        return json(res, 200, await users.request(await decode(req, 4096)));
      if (route === 'POST /auth/verify') return json(res, 200, users.verify(await decode(req, 4096)));
      const { email, expiresAt, hash } = users.authenticate(req.headers.authorization);
      if (route === 'GET /auth/me') return json(res, 200, { email, expiresAt, models: permitted });
      if (route === 'POST /auth/logout') return json(res, 200, users.logout(hash));
      if (route === 'GET /v1/models')
        return json(res, 200, { data: permitted.map((id) => ({ id, object: 'model' })) });
      if (route === 'POST /v1/chat/completions')
        return await relay(req, res, { base, apiKey, permitted });
      throw new AppError('Unknown route', 404);
    } catch (error) {
      if (res.destroyed || res.headersSent) return res.destroy();
      const reason = publicError(error);
      json(
        res,
        error instanceof AppError ? error.status : reason.code === 'invalid_input' ? 400 : 500,
        reason,
      );
    }
  });
  try {
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
  } catch (error) {
    users.close();
    throw error;
  }
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    async close() {
      if (!server.listening) return;
      const done = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections();
      await done;
      users.close();
    },
  };
}
