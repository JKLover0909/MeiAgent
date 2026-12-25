import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { startServer } from '../../apps/server/src/server.mjs';

export async function gateway(t, handler) {
  const seen = [];
  const server = createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const body =
      text && req.headers['content-type']?.includes('application/json') ? JSON.parse(text) : text;
    seen.push({ path: req.url, method: req.method, body });
    await handler({ req, res, body, index: seen.length - 1 });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return { base: 'http://127.0.0.1:' + server.address().port, seen };
}

export async function api(t, env = {}) {
  const root = mkdtempSync(join(tmpdir(), 'meiagent-api-'));
  const folder = join(root, 'files');
  const options = { profile: join(root, 'data'), folder, env };
  let app = await startServer(options);
  t.after(async () => {
    await app.close();
    rmSync(root, { recursive: true, force: true });
  });
  const headers = {
    'Content-Type': 'application/json',
    Authorization: 'Bearer ' + app.launchUrl.split('#session=')[1],
  };
  const call = async (name, args = {}) => {
    const response = await fetch(app.origin + '/api/' + name, {
      method: 'POST',
      body: JSON.stringify(args),
      headers,
    });
    const value = await response.json();
    if (!response.ok) throw Object.assign(Error(value.message), { status: response.status });
    return value;
  };
  async function until(id, predicate) {
    for (let i = 0; i < 350; i++) {
      const state = await call('thread', { id });
      if (predicate(state)) return state;
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    throw Error('Timed out waiting for the conversation');
  }
  async function restart() {
    await app.close();
    app = await startServer(options);
    headers.Authorization = 'Bearer ' + app.launchUrl.split('#session=')[1];
    return app.launchUrl;
  }
  return {
    call,
    until,
    folder,
    get origin() {
      return app.origin;
    },
    headers,
    restart,
  };
}
