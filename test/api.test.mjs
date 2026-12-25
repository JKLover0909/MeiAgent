import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { api, gateway } from './helpers/http.mjs';
import { readOffice } from '../packages/documents/office.mjs';
import { readWorkbook } from '../packages/workbook/sheets.mjs';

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

test('Restart keeps follow-ups for review with attachments and deduplicates submitted requests', async (t) => {
  const remote = await gateway(t, ({ res }) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'Preparing' } }] }) + '\n\n');
  });
  const { call, restart, until, folder } = await api(t, {
    MEIAGENT_BASE_URL: remote.base,
    MEIAGENT_MODELS: 'demo',
  });
  const { initial: workspace } = await call('bootstrap');
  const { id: thread } = await call('newThread', { workspace });
  const start = { thread, model: 'demo', id: randomUUID(), text: 'Start' };
  await call('run', start);
  await until(thread, (s) => s.messages.at(-1)?.content === 'Preparing');
  const attachment = await call('attach', {
    thread,
    name: 'report.txt',
    base64: Buffer.from('demo').toString('base64'),
  });
  const queued = {
    thread,
    id: randomUUID(),
    text: '/write later.txt\nReview first',
    model: 'local',
    mode: 'auto',
    attachments: [attachment.id],
  };
  await call('run', queued);
  assert.equal((await call('run', queued)).repeated, true);
  assert.equal((await call('thread', { id: thread })).queue.length, 1);
  await restart();
  assert.equal((await call('run', start)).repeated, true);
  assert.equal((await call('run', queued)).repeated, true);
  const state = await call('thread', { id: thread });
  assert.equal(state.running, false);
  assert.equal(state.queue[0].review, true);
  assert.equal(state.messages.length, 2);
  await assert.rejects(call('detach', { thread, id: attachment.id }), /used/);
  await call('run', { thread, model: 'local', text: '/list' });
  const idle = await until(thread, (s) => !s.running);
  assert.equal(idle.queue.length, 1);
  assert.equal(existsSync(join(folder, 'later.txt')), false);
  await call('editThread', { id: thread, changes: { draft: 'Still editing' } });
  await assert.rejects(call('restoreDraft', { thread, id: queued.id }), /current draft/);
  await call('editThread', { id: thread, changes: { draft: '' } });
  const draft = await call('restoreDraft', { thread, id: queued.id });
  assert.equal(draft.mode, 'ask');
  assert.equal(draft.attachments[0].id, attachment.id);
  assert.equal(draft.text, queued.text);
  await restart();
  const final = await call('thread', { id: thread });
  assert.deepEqual(final.queue, []);
  assert.equal(final.thread.draft, queued.text);
  assert.equal(final.draftFiles[0].id, attachment.id);
  assert.equal(existsSync(join(folder, 'later.txt')), false);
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

test('Offline totals cover twelve workspace files and export beyond the preview', async (t) => {
  const { call, folder, until } = await api(t);
  const { initial: workspace } = await call('bootstrap');
  const { id: thread } = await call('newThread', { workspace });
  const inputs = Array.from({ length: 12 }, (_, i) => {
    const file = 'month ' + (i + 1) + '.csv';
    const rows = Array.from({ length: 120 }, (_, n) => ['ID' + n, i + 1, 'kg'].join(','));
    writeFileSync(join(folder, file), ['Key,Cost,Unit', ...rows].join('\n'));
    return file;
  });
  const text = ['/sum | Cost | Key | year.xlsx', ...inputs].join('\n');
  await call('run', { thread, text, model: 'local', mode: 'read' });
  const first = await until(thread, (s) => !s.running);
  assert.equal(first.messages.at(-1).meta.status, 'error');
  const output = join(folder, 'year.xlsx');
  assert.equal(existsSync(output), false);
  await call('run', { thread, text, model: 'local' });
  const pending = await until(thread, (s) => s.approval);
  await call('decide', { thread, id: pending.approval.id, choice: 'allow' });
  const done = await until(thread, (s) => !s.running);
  const reply = done.messages.at(-1);
  assert.match(reply.content, /100\/120/);
  assert.equal(reply.meta.sources.length, 12);
  const [totals, evidence] = await readWorkbook(readFileSync(output));
  assert.equal(totals.rows.length, 121);
  assert.deepEqual(totals.rows[120], ['ID119', 78, 12, 'kg']);
  assert.equal(evidence.rows.length, 13);
  assert.equal(evidence.rows[12][8], 120);
});

function stream(res, items) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  for (const item of items)
    res.write('data: ' + JSON.stringify({ choices: [{ delta: item }] }) + '\r\n\r\n');
  res.end('data: [DONE]\r\n\r\n');
}

test('Questions accept text even in read-only mode and never grant a file permission', async (t) => {
  const service = await gateway(t, ({ res, index }) => {
    if (!index) {
      const args = { question: 'Which month?', options: ['March', 'April', 'March'] };
      stream(res, [
        {
          tool_calls: [
            { id: 'month', function: { name: 'ask_user', arguments: JSON.stringify(args) } },
            { id: 'later', function: { name: 'list_files', arguments: '{}' } },
          ],
        },
      ]);
    } else stream(res, [{ content: 'Month selected.' }]);
  });
  const { call, until } = await api(t, { MEIAGENT_BASE_URL: service.base, MEIAGENT_MODELS: 'test' });
  const { initial: workspace } = await call('bootstrap');
  const { id: thread } = await call('newThread', { workspace });
  await call('run', { thread, text: 'Prepare a report', model: 'test', mode: 'read' });
  const { approval } = await until(thread, (s) => s.approval);
  assert.equal(approval.kind, 'question');
  assert.deepEqual(approval.options, ['March', 'April']);
  assert.equal(approval.remember, false);
  const decide = (choice, text) => call('decide', { id: approval.id, thread, choice, text });
  await assert.rejects(decide('thread'), /Unknown permission/);
  await assert.rejects(decide('answer', '  '), /Enter a reply/);
  await decide('answer', 'May');
  const state = await until(thread, (s) => !s.running);
  assert.deepEqual(state.messages.at(-1).meta.clarifications, [
    { question: 'Which month?', text: 'May' },
  ]);
  const [answer, skipped] = service.seen[1].body.messages.slice(-2);
  assert.deepEqual(JSON.parse(answer.content), { answer: 'May' });
  assert.equal(JSON.parse(skipped.content).skipped, true);
  await call('run', { thread, text: 'Use the same month', model: 'test' });
  await until(thread, (s) => !s.running);
  assert.match(service.seen[2].body.messages[1].content, /May/);
});

test('A revised automatic task cancels the original batch and waits for explicit review', async (t) => {
  const service = await gateway(t, ({ res, index }) => {
    const write = (path) => ({
      id: path,
      function: { name: 'write_text', arguments: JSON.stringify({ path, content: 'Report' }) },
    });
    if (index === 0) stream(res, [{ tool_calls: [write('draft.py'), write('unexpected.txt')] }]);
    else if (index === 1) stream(res, [{ tool_calls: [write('summary.txt')] }]);
    else stream(res, [{ content: 'Finished' }]);
  });
  const { call, until, folder } = await api(t, {
    MEIAGENT_BASE_URL: service.base,
    MEIAGENT_MODELS: 'demo',
  });
  const { initial: workspace } = await call('bootstrap');
  const { id: thread } = await call('newThread', { workspace });
  await call('run', { thread, text: 'Make a script', model: 'demo', mode: 'auto' });
  const { approval } = await until(thread, (s) => s.approval);
  assert.equal(approval.allowRevision, true);
  await assert.rejects(
    call('decide', { thread, id: approval.id, choice: 'answer', text: 'bad' }),
    /Unknown permission/,
  );
  const text = 'Save the summary as plain text.';
  await call('decide', { thread, id: approval.id, choice: 'revise', text });
  const next = await until(thread, (s) => s.approval?.path === 'summary.txt');
  const messages = service.seen[1].body.messages;
  assert.deepEqual(messages.at(-1), { role: 'user', content: text });
  assert.equal(JSON.parse(messages.at(-2).content).skipped, true);
  assert.equal(JSON.parse(messages.at(-3).content).executed, false);
  assert.match(messages[0].content, /Permission mode: ask/);
  assert.equal(existsSync(join(folder, 'summary.txt')), false);
  await call('decide', { thread, id: next.approval.id, choice: 'allow' });
  await until(thread, (s) => !s.running);
  assert.equal(readFileSync(join(folder, 'summary.txt'), 'utf8'), 'Report');
  assert.equal(existsSync(join(folder, 'draft.py')), false);
  assert.equal(existsSync(join(folder, 'unexpected.txt')), false);
});

test('A model can propose workspace skills only after review, including in automatic mode', async (t) => {
  const skill = { name: 'Check summary', prompt: 'Compare the supplied totals with their source rows.' };
  const remote = await gateway(t, ({ res, index }) => {
    if (index === 0)
      return stream(res, [
        {
          tool_calls: [
            {
              id: 'skill',
              index: 0,
              function: {
                name: 'create_skill',
                arguments: JSON.stringify(skill),
              },
            },
          ],
        },
      ]);
    stream(res, [{ content: 'Ready.' }]);
  });
  const { call, until } = await api(t, { MEIAGENT_BASE_URL: remote.base, MEIAGENT_MODELS: 'demo' });
  const { initial: workspace } = await call('bootstrap');
  const { id: thread } = await call('newThread', { workspace });
  const list = async () => (await call('project', { id: workspace })).skills.filter((s) => !s.builtin);
  await call('run', { thread, model: 'demo', text: 'Create a skill to check summaries', mode: 'auto' });
  const { approval } = await until(thread, (s) => s.approval);
  assert.equal(approval.kind, 'skill');
  assert.equal(approval.remember, false);
  assert.equal(approval.detail, skill.name + '\n\n' + skill.prompt);
  assert.deepEqual(await list(), []);
  await call('decide', { id: approval.id, thread, choice: 'allow' });
  await until(thread, (s) => !s.running);
  const [saved] = await list();
  assert.equal(saved.prompt, skill.prompt);
  await call('run', { thread, model: 'demo', text: 'Summarize', skillId: saved.id, mode: 'read' });
  await until(thread, (s) => !s.running);
  assert.ok(remote.seen.at(-1).body.messages[0].content.includes(skill.prompt));
  assert.equal(
    remote.seen.at(-1).body.tools.some((tool) => tool.function.name === 'create_skill'),
    false,
  );
});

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

test('a follow-up can search a previous attachment only in the same conversation and at the same endpoint', async (t) => {
  let path;
  function askForFile(res) {
    stream(res, [
      {
        tool_calls: [
          {
            index: 0,
            id: 'lookup',
            function: {
              name: 'document_search',
              arguments: JSON.stringify({ query: 'sparrow', paths: [path] }),
            },
          },
        ],
      },
    ]);
  }
  const first = await gateway(t, ({ index, res }) => {
    if (index === 1 || index === 3) return askForFile(res);
    stream(res, [{ content: 'Done' }]);
  });
  const second = await gateway(t, ({ index, res }) => {
    if (!index) return askForFile(res);
    if (index === 1)
      return stream(res, [
        {
          tool_calls: [
            {
              index: 0,
              id: 'prior',
              function: { name: 'conversation_search', arguments: JSON.stringify({ query: 'violet' }) },
            },
          ],
        },
      ]);
    stream(res, [{ content: 'Done' }]);
  });
  const { call, until } = await api(t, { MEIAGENT_BASE_URL: first.base, MEIAGENT_MODELS: 'tools' });
  const workspace = (await call('bootstrap')).initial;
  const { id: thread } = await call('newThread', { workspace });
  const file = await call('attach', {
    thread,
    name: 'notes.txt',
    base64: Buffer.from('Line 1\nsparrow 48').toString('base64'),
  });
  path = 'attachment/' + file.id + '/notes.txt';
  const submit = async (id, text, attachments = []) => {
    await call('run', { thread: id, text, model: 'tools', mode: 'read', attachments });
    const result = await until(id, (state) => !state.running);
    const answer = result.messages.at(-1);
    assert.equal(answer.meta.status, 'done', answer.meta.error?.message);
    return answer;
  };
  await submit(thread, 'violet sample', [file.id]);
  const answer = await submit(thread, 'Find the next entry.');
  const previous = JSON.stringify(first.seen[1].body.messages);
  assert(previous.includes(path));
  assert(!previous.includes('sparrow 48'));
  assert.match(first.seen[2].body.messages.at(-1).content, /sparrow 48/);
  assert.equal(answer.meta.sources[0].attachmentId, file.id);
  assert.equal(answer.meta.sources[0].location, 'L2');
  const other = await call('newThread', { workspace });
  await submit(other.id, 'Try elsewhere');
  assert(!JSON.stringify(first.seen[4].body.messages).includes('sparrow 48'));
  await call('preferences', { changes: { baseUrl: second.base } });
  await submit(thread, 'Next request');
  assert(!JSON.stringify(second.seen[0].body.messages).includes(file.id));
  assert(!JSON.stringify(second.seen).includes('sparrow 48'));
  assert.equal(second.seen[2].body.messages.at(-1).content, '[]');
  assert.equal((await call('search', { workspace, query: 'violet' })).length, 1);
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
