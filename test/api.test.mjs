import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { api, gateway } from './helpers/http.mjs';
import { readOffice } from '../packages/documents/office.mjs';

test('loopback API requires a session, checks origin and isolates attachments by thread', async (t) => {
  const { call, origin, headers } = await api(t);
  const workspace = (await call('bootstrap')).initial;
  const a = await call('newThread', { workspace }),
    b = await call('newThread', { workspace });
  const item = await call('attach', {
    thread: a.id,
    name: 'A.txt',
    base64: Buffer.from('A').toString('base64'),
  });
  await assert.rejects(call('preview', { thread: b.id, attachmentId: item.id }), /another conversation/);
  assert.equal((await call('preview', { thread: a.id, attachmentId: item.id })).source, 'A');
  const anonymous = await fetch(origin + '/api/bootstrap', { method: 'POST' });
  assert.equal(anonymous.status, 401);
  const other = await fetch(origin + '/api/bootstrap', {
    method: 'POST',
    headers: { ...headers, Origin: 'https://example.org' },
    body: '{}',
  });
  assert.equal(other.status, 403);
  await assert.rejects(
    call('saveText', { workspace, path: '../notes.txt', content: 'x' }),
    /invalid path/,
  );
});

test('offline approvals, queue, alternate copy and cancellation through the normal endpoints', async (t) => {
  const { call, folder, until } = await api(t);
  const workspace = (await call('bootstrap')).initial;
  const { id: thread } = await call('newThread', { workspace });
  const send = (text) => call('run', { thread, text, model: 'local' });
  const file = join(folder, 'notes.docx');
  await send('/word notes.docx\n# Hello\nFirst draft');
  const first = await until(thread, (s) => s.approval);
  assert.equal(existsSync(file), false);
  assert.equal(first.approval.kind, 'create');
  await call('decide', { thread, id: first.approval.id, choice: 'allow' });
  await send('/list');
  const settled = await until(thread, (s) => !s.running && s.messages.length === 4);
  assert.match(settled.messages.at(-1).content, /notes.docx/);
  assert.equal(readOffice(readFileSync(file), 'docx')[0].text, 'Hello');
  await send('/word notes.docx\nUpdated');
  const next = await until(thread, (s) => s.approval);
  await call('decide', { thread, id: next.approval.id, choice: 'copy' });
  await until(thread, (s) => !s.running);
  assert.equal(readOffice(readFileSync(file), 'docx')[0].text, 'Hello');
  assert.equal(readOffice(readFileSync(join(folder, 'notes (1).docx')), 'docx')[0].text, 'Updated');
  await send('/write never.txt\nnever');
  await until(thread, (s) => s.approval);
  await call('stop', { thread });
  assert.equal((await until(thread, (s) => !s.running)).messages.at(-1).meta.status, 'stopped');
  assert.equal(existsSync(join(folder, 'never.txt')), false);
});

function stream(res, items) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  for (const item of items)
    res.write('data: ' + JSON.stringify({ choices: [{ delta: item }] }) + '\r\n\r\n');
  res.end('data: [DONE]\r\n\r\n');
}

test('real HTTP model stream assembles split calls, reads source and requests permission before writing', async (t) => {
  const service = await gateway(t, ({ res, index }) => {
    if (index === 0)
      stream(res, [
        { tool_calls: [{ id: 'call_1', index: 0, function: { name: 'read_file', arguments: '{"pa' } }] },
        { tool_calls: [{ index: 0, function: { arguments: 'th":"data.txt"}' } }] },
      ]);
    else if (index === 1)
      stream(res, [
        {
          tool_calls: [
            {
              id: 'call_2',
              index: 0,
              function: {
                name: 'write_text',
                arguments: JSON.stringify({ path: 'résumé.txt', content: 'Đã đọc' }),
              },
            },
          ],
        },
      ]);
    else stream(res, [{ content: 'Đã ' }, { content: 'lưu.' }]);
  });
  const { call, until, folder } = await api(t, {
    MEIAGENT_BASE_URL: service.base + '/v1',
    MEIAGENT_MODELS: 'office',
  });
  writeFileSync(join(folder, 'data.txt'), 'Sample source 42');
  const workspace = (await call('bootstrap')).initial;
  const { id: thread } = await call('newThread', { workspace });
  await call('run', { thread, model: 'office', text: 'Read and write a summary' });
  const { approval } = await until(thread, (state) => state.approval);
  assert.equal(service.seen[1].path, '/v1/chat/completions');
  assert.match(service.seen[1].body.messages.at(-1).content, /Sample source 42/);
  assert.equal(approval.path, 'résumé.txt');
  const decision = { thread, id: approval.id, choice: 'allow' };
  await call('decide', decision);
  await assert.rejects(call('decide', decision), /expired/);
  const final = await until(thread, (state) => !state.running);
  assert.equal(final.messages.at(-1).content, 'Đã lưu.');
  assert.equal(final.messages.at(-1).meta.artifacts[0].path, 'résumé.txt');
  assert.equal(readFileSync(join(folder, 'résumé.txt'), 'utf8'), 'Đã đọc');
  assert.equal(final.messages.at(-1).meta.sources[0].label, 'data.txt');
});

test('read-only mode cannot execute writes even if the remote model requests one', async (t) => {
  const service = await gateway(t, ({ res, index }) => {
    if (!index)
      stream(res, [
        {
          tool_calls: [
            { index: 0, function: { name: 'write_text', arguments: '{"path":"a.txt","content":"x"}' } },
          ],
        },
      ]);
    else stream(res, [{ content: 'Access denied.' }]);
  });
  const { call, until, folder } = await api(t, {
    MEIAGENT_BASE_URL: service.base,
    MEIAGENT_MODELS: 'test',
  });
  const { id: thread } = await call('newThread', { workspace: (await call('bootstrap')).initial });
  await call('run', { thread, model: 'test', text: 'Write X', mode: 'read' });
  await until(thread, (s) => !s.running);
  assert.equal(
    service.seen[0].body.tools.some((tool) => tool.function.name === 'write_text'),
    false,
  );
  assert.match(service.seen[1].body.messages.at(-1).content, /tool_disabled/);
  assert.equal(existsSync(join(folder, 'a.txt')), false);
});
