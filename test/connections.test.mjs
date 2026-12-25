import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { api, gateway } from './helpers/http.mjs';
import { testServer } from './helpers/tools.mjs';
import { Settings } from '../apps/server/src/settings.mjs';
import { createVault } from '../apps/desktop/electron/vault.mjs';
import { fixture } from './helpers/fixture.mjs';

const ok = (res, body) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

test('Managed sign-in requires verification, pins the profile, locks settings, and supports logout', async (t) => {
  const nonce = randomUUID(),
    token = randomUUID(),
    email = 'person@example.org';
  const remote = await gateway(t, ({ req, res, body }) => {
    if (req.url === '/auth/request') return ok(res, { nonce, resend_after: 2 });
    if (req.url === '/auth/verify' && body.code === '123456' && body.nonce === nonce)
      return ok(res, { token });
    if (req.headers.authorization === 'Bearer ' + token) return ok(res, { email });
    res.writeHead(401);
    res.end();
  });
  const { call } = await api(t, { MEIAGENT_AUTH_URL: remote.base, MEIAGENT_MODELS: 'work' });
  const info = await call('bootstrap');
  assert.equal(info.unlocked, false);
  assert(!info.workspaces);
  await assert.rejects(call('newThread', { workspace: randomUUID() }), /Sign in/);
  await call('loginRequest', { email });
  await assert.rejects(call('loginRequest', { email }), /Wait/);
  await assert.rejects(call('loginVerify', { code: '000000' }), /account/);
  await call('loginVerify', { code: '123456' });
  const ready = await call('bootstrap');
  assert(!JSON.stringify(ready).includes(token));
  assert.equal(ready.settings.account, email);
  await assert.rejects(
    call('preferences', { changes: { baseUrl: 'https://example.org/v1' } }),
    /managed/,
  );
  await call('logout');
  assert.equal((await call('bootstrap')).unlocked, false);
  await assert.rejects(call('loginRequest', { email: 'other@example.org' }), /separate profile/);
  assert.equal(remote.seen.at(-1).path, '/auth/logout');
});

test('A user-supplied API key only applies to its original endpoint and stays out of preferences', async (t) => {
  const { db, profile } = fixture(t);
  const key = randomUUID();
  const baseUrl = 'https://one.example.org/v1';
  const other = 'https://two.example.org/v1';
  const settings = new Settings(db, { env: {} });
  assert.equal(createVault(profile, { isEncryptionAvailable: () => false }), undefined);
  const info = settings.update({ baseUrl, apiKey: key, models: ['test'] });
  assert(!JSON.stringify(info).includes(key));
  assert(!JSON.stringify(db.get('preferences')).includes(key));
  assert.equal(settings.trial({ baseUrl: other }).key, '');
  assert.equal(settings.trial({ baseUrl: baseUrl + '/' }).key, key);
  assert.throws(() => settings.update({ baseUrl: '', apiKey: randomUUID() }));
  assert.equal(settings.key(), key);
  settings.update({ baseUrl: other });
  assert.equal(settings.key(), '');
  assert.throws(() => settings.update({ baseUrl: other + '?parameter=2' }));
});

test('Feedback waits locally and retries with a stable idempotency key', async (t) => {
  const ids = [];
  const remote = await gateway(t, ({ req, res, index }) => {
    ids.push(req.headers['idempotency-key']);
    if (!index) {
      res.writeHead(503);
      res.end();
    } else ok(res, {});
  });
  const { call } = await api(t);
  const content = 'Sample problem description';
  assert.deepEqual(await call('feedback', { content }), { delivered: 0, pending: 1 });
  await call('preferences', { changes: { feedbackUrl: remote.base } });
  assert.equal((await call('feedback')).pending, 1);
  assert.deepEqual(await call('feedback'), { delivered: 1, pending: 0 });
  assert.equal(ids.length, 2);
  assert.equal(ids[0], ids[1]);
  assert.equal(remote.seen[1].body.content, content);
});

test('Discover the same test service over MCP stdio and HTTP and scope servers to one project', async (t) => {
  const server = createServer(async (req, res) => {
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    const instance = testServer();
    await instance.connect(transport);
    res.on('close', () => void instance.close());
    await transport.handleRequest(req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const { call } = await api(t);
  const workspace = (await call('bootstrap')).initial;
  await call('preferences', { changes: { mcp: true } });
  for (const spec of [
    { kind: 'stdio', target: process.execPath, args: [join(import.meta.dirname, 'helpers/tools.mjs')] },
    { kind: 'http', target: 'http://127.0.0.1:' + server.address().port + '/mcp' },
  ]) {
    const list = await call('registerServer', { workspace, server: { ...spec, name: spec.kind } });
    const { id } = list.at(-1);
    const tools = await call('discover', { workspace, id });
    assert.equal(tools[0].name, 'area');
    assert.equal(tools[0].inputSchema.properties.height.type, 'number');
  }
  const other = await call('addProject', { name: 'Isolated' });
  assert.equal((await call('project', { id: other.id })).servers.length, 0);
});

test('MCP invocation requires a fresh decision in automatic mode and returns the real result', async (t) => {
  let serverId;
  const model = await gateway(t, ({ res, index }) => {
    const message =
      index === 0
        ? {
            tool_calls: [
              {
                id: 'rectangle',
                type: 'function',
                function: {
                  name: 'mcp',
                  arguments: JSON.stringify({
                    serverId,
                    tool: 'area',
                    parameters: { width: 7, height: 11 },
                  }),
                },
              },
            ],
          }
        : { content: 'Result is 77.' };
    ok(res, { choices: [{ message }] });
  });
  const { call, until } = await api(t, { MEIAGENT_BASE_URL: model.base, MEIAGENT_MODELS: 'test' });
  const workspace = (await call('bootstrap')).initial;
  await call('preferences', { changes: { mcp: true } });
  const [server] = await call('registerServer', {
    workspace,
    server: {
      name: 'Shapes',
      kind: 'stdio',
      target: process.execPath,
      args: [join(import.meta.dirname, 'helpers/tools.mjs')],
    },
  });
  serverId = server.id;
  const { id: thread } = await call('newThread', { workspace });
  await call('run', { thread, model: 'test', mode: 'auto', text: 'Compute area' });
  const { approval } = await until(thread, (value) => value.approval);
  assert.equal(approval.kind, 'mcp');
  assert.equal(approval.remember, false);
  await assert.rejects(call('decide', { thread, id: approval.id, choice: 'thread' }));
  await call('decide', { thread, id: approval.id, choice: 'allow' });
  const result = await until(thread, (value) => !value.running);
  assert.equal(result.messages.at(-1).meta.status, 'done');
  assert.equal(JSON.parse(model.seen[1].body.messages.at(-1).content).content, '77');
});

test('Only configured local programs get an approval prompt and run as a direct process', async (t) => {
  const remote = await gateway(t, ({ res, index }) => {
    const message = index
      ? { content: 'Complete' }
      : {
          tool_calls: [
            {
              id: 'version',
              type: 'function',
              function: {
                name: 'run_command',
                arguments: JSON.stringify({ program: process.execPath, args: ['--version'] }),
              },
            },
          ],
        };
    ok(res, { choices: [{ message }] });
  });
  const { call, until } = await api(t, {
    MEIAGENT_BASE_URL: remote.base,
    MEIAGENT_MODELS: 'test',
    MEIAGENT_COMMANDS: process.execPath,
  });
  await call('preferences', { changes: { commands: true } });
  const { id: thread } = await call('newThread', { workspace: (await call('bootstrap')).initial });
  await call('run', { thread, model: 'test', mode: 'auto', text: 'Report runtime version' });
  const { approval } = await until(thread, (s) => s.approval);
  assert.equal(approval.kind, 'command');
  assert.deepEqual(JSON.parse(approval.detail), [process.execPath, '--version']);
  assert(!approval.remember);
  await call('decide', { thread, id: approval.id, choice: 'allow' });
  await until(thread, (s) => !s.running);
  const result = JSON.parse(remote.seen.at(-1).body.messages.at(-1).content);
  assert.equal(result.output.trim(), process.version);
});
