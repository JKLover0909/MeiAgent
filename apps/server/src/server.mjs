import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { delimiter, extname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import pkg from '../../../package.json' with { type: 'json' };
import { Store } from './store.mjs';
import { Runs } from './runs.mjs';
import { Settings } from './settings.mjs';
import { createRoutes } from './routes.mjs';
import { registerWorkspace } from '../../../packages/workspace/files.mjs';
import { Updates } from '../../../packages/integrations/updates.mjs';
import { AppError, requireThat, publicError } from '../../../packages/protocol/errors.mjs';

const staticDir = resolve(import.meta.dirname, '../../app/dist');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};
const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-src blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};
function json(response, status, data) {
  response.writeHead(status, { ...headers, 'Content-Type': 'application/json;charset=utf-8' });
  response.end(JSON.stringify(data));
}
async function decode(req, limit = 2000000) {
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
function serve(route, response) {
  const file = route === '/' ? 'index.html' : route.slice(1);
  requireThat(
    /^(?:assets\/[a-zA-Z0-9_.-]+|index\.html|icon\.png|favicon\.ico)$/.test(file),
    'Not found',
    404,
  );
  const type = types[extname(file)];
  requireThat(type, 'Not found', 404);
  const bytes = readFileSync(join(staticDir, file));
  response.writeHead(200, { ...headers, 'Content-Type': type });
  response.end(bytes);
}

export async function startServer({
  env = process.env,
  profile = env.MEIAGENT_HOME || join(homedir(), '.meiagent'),
  folder = env.MEIAGENT_WORKSPACE || join(homedir(), 'MeiAgent', 'Workspace'),
  port = 0,
  native = {},
  vault,
} = {}) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const db = new Store(profile);
  const settings = new Settings(db, { env, vault });
  await settings.resume();
  const initial = registerWorkspace(db, folder).id;
  const clients = new Set();
  const broadcast = (event) => {
    if (!settings.unlocked) return;
    const line = JSON.stringify(event) + '\n';
    for (const res of clients) {
      if (res.writableLength > 2000000) res.destroy();
      else res.write(line);
    }
    if (event.type === 'finish' && settings.current.notify) native.notify?.(event.answer.meta.status);
  };
  const commands = (env.MEIAGENT_COMMANDS || '')
    .split(delimiter)
    .map((s) => s.trim())
    .filter(Boolean);
  const runs = new Runs({ settings, db, commands, broadcast });
  const updates = new Updates({ profile, env, version: pkg.version, notify: broadcast });
  const routes = createRoutes({ settings, db, runs, native, commands, initial, updates });
  const token = randomBytes(32).toString('base64url');
  let host, origin;
  const periodic = setInterval(() => {
    for (const res of clients) res.write('\n');
  }, 20000);
  periodic.unref();
  async function handle(req, res) {
    const route = req.url;
    requireThat(req.headers.host === host, 'Invalid host', 403);
    requireThat(!req.headers.origin || req.headers.origin === origin, 'Cross-site request refused', 403);
    if (req.method === 'GET' && route === '/health')
      return json(res, 200, { name: 'MeiAgent', version: pkg.version });
    if (req.method === 'GET' && !route.startsWith('/api/')) return serve(route, res);
    requireThat(
      req.headers.authorization === 'Bearer ' + token,
      'Open the link shown by MeiAgent',
      401,
      'session',
    );
    if (req.method === 'GET' && route === '/api/events') {
      requireThat(settings.unlocked, 'Sign in first', 401);
      res.writeHead(200, {
        ...headers,
        'Content-Type': 'application/x-ndjson',
        Connection: 'keep-alive',
      });
      clients.add(res);
      res.write('{"type":"ready"}\n');
      res.once('close', () => clients.delete(res));
      return;
    }
    requireThat(req.method === 'POST', 'Method not supported', 405);
    if (route === '/api/download') {
      const { name, bytes } = routes.download(await decode(req));
      res.writeHead(200, {
        ...headers,
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(name),
        'Content-Length': bytes.length,
      });
      return res.end(bytes);
    }
    const matched = /^\/api\/([a-zA-Z]+)$/.exec(route);
    requireThat(matched, 'Unknown endpoint', 404);
    const op = matched[1];
    const args = await decode(req, ['attach', 'upload'].includes(op) ? 35 * 1024 * 1024 : 3500000);
    requireThat(args && typeof args === 'object' && !Array.isArray(args), 'Expected a JSON object');
    const value = await routes.call(op, args);
    if (op === 'logout') for (const stream of clients) stream.end('{"type":"locked"}\n');
    return json(res, 200, value);
  }
  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (res.headersSent) return res.destroy();
      const reason = publicError(error);
      json(
        res,
        error instanceof AppError ? error.status : reason.code === 'invalid_input' ? 400 : 500,
        reason,
      );
    });
  });
  server.listen(port, '127.0.0.1');
  try {
    await once(server, 'listening');
  } catch (error) {
    clearInterval(periodic);
    db.close();
    throw error;
  }
  host = '127.0.0.1:' + server.address().port;
  origin = 'http://' + host;
  return {
    origin,
    launchUrl: origin + '/#session=' + token,
    async close() {
      clearInterval(periodic);
      for (const client of clients) client.end();
      const closed = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections();
      await runs.close();
      await settings.close();
      await closed;
      db.close();
    },
  };
}
