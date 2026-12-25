import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, gateway } from './helpers/http.mjs';
import { bookService } from './helpers/meibook.mjs';

function stream(res, events) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  for (const event of events) res.write('data: ' + JSON.stringify(event) + '\n\n');
  res.end();
}

test('Meibook password sessions stay on the local service and scope history to the verified account', async (t) => {
  const remote = await bookService(t);
  const { call, until } = await api(t);
  const workspace = (await call('bootstrap')).initial;
  const { id: thread } = await call('newThread', { workspace });
  const signIn = (email) =>
    call('preferences', {
      changes: {
        meibookUrl: remote.base,
        meibookAuth: 'password',
        meibookLogin: { email, password: remote.password },
      },
    });
  async function ask(model, attachments = []) {
    await call('run', { thread, text: 'Sample question', model, attachments });
    return (await until(thread, (s) => !s.running)).messages.at(-1);
  }
  await assert.rejects(signIn('first@example.org'), /initial password/);
  assert.equal(remote.active(), false);
  assert.equal((await call('bootstrap')).settings.meibookUrl, '');
  const settings = await signIn('user@example.org');
  assert.equal(settings.meibookAccount, 'user@example.org');
  const topics = await call('bookTopics', { url: remote.base });
  assert.deepEqual(topics, [{ id: 'all' }, { id: 'demo', vi: 'Tài liệu mẫu', ja: 'サンプル' }]);
  assert.equal(settings.employeeId, '');
  const quality = await ask('book:qa');
  assert.equal(quality.meta.status, 'done');
  assert.match(quality.meta.sources[0].label, /sample_checks/);
  assert.equal(quality.meta.sources[0].bookPage, undefined);
  const first = remote.seen.at(-1).body;
  assert.equal(first.employee_id, 'demo-user');
  assert.deepEqual(first.conversation_context, []);
  assert.equal((await ask('book:qa')).meta.status, 'done');
  assert.equal(remote.seen.at(-1).body.conversation_context.length, 2);
  const { id } = await call('attach', {
    thread,
    name: 'sample.txt',
    base64: Buffer.from('sample').toString('base64'),
  });
  const work = await ask('book:work', [id]);
  assert.equal(work.meta.status, 'done');
  assert.deepEqual(work.meta.notices, []);
  assert.equal(remote.seen.at(-1).method, 'DELETE');
  const study = await ask('book:research');
  assert.equal(study.meta.sources[0].label, 'Guide & 流れ.pdf');
  assert.equal(study.meta.sources[0].bookPage, 'research');
  assert.equal(study.meta.sources[1].bookPage, undefined);
  const reference = { workspace, thread, bookSource: { message: study.id, index: 0 } };
  const page = await call('preview', { ...reference, label: 'ignored.pdf', location: '17' });
  assert.equal(page.kind, 'image');
  const query = new URL(remote.seen.at(-1).path, remote.base);
  assert.equal(query.pathname, '/sources/preview');
  assert.equal(query.searchParams.get('file'), 'Guide & 流れ.pdf');
  assert.equal(query.searchParams.get('page'), '7');
  assert.equal(query.searchParams.get('mode'), 'research');
  assert.equal(query.searchParams.get('source_scope'), 'topic');
  await assert.rejects(
    call('preview', { ...reference, bookSource: { message: study.id, index: 1 } }),
    /unavailable/i,
  );
  const other = await call('newThread', { workspace });
  await assert.rejects(call('preview', { ...reference, thread: other.id }), /unavailable/i);
  const responses = JSON.stringify([
    settings,
    await call('bootstrap'),
    await call('thread', { id: thread }),
  ]);
  for (const secret of [remote.cookie, remote.csrf, remote.password])
    assert.equal(responses.includes(secret), false);
  await assert.rejects(
    call('preferences', { changes: { meibookUrl: 'https://other.example.org' } }),
    /Sign out/,
  );
  assert.equal((await call('bookLogout')).ok, true);
  assert.equal(remote.active(), false);
  const afterLogout = remote.seen.length;
  await assert.rejects(call('preview', reference), /Meibook/);
  assert.equal((await ask('book:qa')).meta.status, 'error');
  assert.equal(remote.seen.length, afterLogout);
  await signIn('another@example.org');
  const beforePreview = remote.seen.length;
  await assert.rejects(call('preview', reference), /Meibook/);
  assert.equal(remote.seen.length, beforePreview);
  assert.equal((await ask('book:qa')).meta.status, 'done');
  const second = remote.seen.at(-1).body;
  assert.notEqual(second.session_id, first.session_id);
  assert.deepEqual(second.conversation_context, []);
  remote.expire();
  assert.equal((await ask('book:qa')).meta.status, 'error');
  assert.equal(remote.seen.at(-1).path, '/auth/password/session');
  assert.equal((await call('bootstrap')).settings.meibookAccount, null);
});

test('Meibook sessions, citations and low-confidence metadata persist per conversation and mode', async (t) => {
  const remote = await gateway(t, ({ res, req, body }) => {
    if (req.url === '/sessions') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ session_id: randomUUID() }));
      return;
    }
    stream(res, [
      { type: 'status', message: 'Preparing evidence' },
      { type: 'sources', sources: [{ title: 'Sheet data', page: 3 }] },
      {
        type: 'meta',
        wms_metadata: body.mode === 'wms' ? { reason_codes: ['SQL_AGENT_ANSWER_UNVERIFIED'] } : undefined,
      },
      { type: 'token', content: 'Sample answer.' },
      { type: 'done' },
    ]);
  });
  const { call, until } = await api(t, { MEIAGENT_MEIBOOK_URL: remote.base });
  const workspace = (await call('bootstrap')).initial;
  const { id: thread } = await call('newThread', { workspace });
  async function send(mode) {
    await call('run', { thread, text: 'Demo query', model: 'book:' + mode });
    return (await until(thread, (s) => !s.running)).messages.at(-1);
  }
  const initial = await send('wms');
  assert.equal(initial.meta.confidence, 'low');
  assert.match(initial.meta.notices[0], /tin cậy thấp/);
  assert.equal(initial.meta.sources[0].location, '3');
  const follow = await send('wms');
  assert.equal(follow.meta.status, 'done');
  assert.equal(remote.seen[1].body.session_id, remote.seen[2].body.session_id);
  assert.equal(remote.seen[2].body.conversation_context.length, 2);
  const research = await send('research');
  assert.equal(research.meta.confidence, undefined);
  const query = remote.seen.at(-1);
  assert.equal(query.path, '/query/stream');
  assert.equal(query.body.research_scope, 'topic');
  assert.equal(query.body.research_topic, 'all');
  assert.notEqual(query.body.session_id, remote.seen[1].body.session_id);
  assert.deepEqual(query.body.conversation_context, []);
});

test('Work keeps the document collection and report route bound to a stored reply', async (t) => {
  const reportId = randomUUID();
  let expired = false;
  const remote = await gateway(t, ({ req, res }) => {
    if (req.url === '/reports/' + reportId) {
      if (expired) return res.writeHead(404).end();
      return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('<h1>Totals</h1>');
    }
    if (req.url.startsWith('/sources/preview?'))
      return res.writeHead(200, { 'Content-Type': 'image/png' }).end('unexpected response');
    const page = { file: 'notes.pdf', page: 2, mode: 'research', source_scope: 'topic' };
    stream(res, [
      {
        type: 'sources',
        sources: [
          page,
          { ...page, mode: 'mkac' },
          page,
          { ...page, source_scope: 'upload', has_page_preview: true },
          { ...page, file: 'other.pdf', url: 'https://example.org/other' },
          { ...page, file: '../outside.pdf' },
        ],
      },
      {
        type: 'artifact',
        artifact_type: 'mes_report',
        artifact: { title: 'Totals', id: reportId, download_url: 'https://example.org/ignored' },
      },
      { type: 'token', content: 'Sample answer.' },
      { type: 'done' },
    ]);
  });
  const { call, until, restart } = await api(t, { MEIAGENT_MEIBOOK_URL: remote.base });
  const workspace = (await call('bootstrap')).initial;
  const { id: thread } = await call('newThread', { workspace });
  await call('run', { thread, model: 'book:work', text: 'Review sample' });
  const answer = (await until(thread, (state) => !state.running)).messages.at(-1);
  assert.deepEqual(
    answer.meta.sources.map((item) => item.bookPage),
    ['research', 'mkac', undefined, undefined, undefined, undefined],
  );
  const open = (index) =>
    call('preview', { workspace, thread, bookSource: { message: answer.id, index } });
  await assert.rejects(open(1), /Invalid Meibook preview/);
  assert.equal(new URL(remote.seen.at(-1).path, remote.base).searchParams.get('mode'), 'mkac');
  await assert.rejects(open(2), /unavailable/);
  await restart();
  const report = await open(5);
  assert.equal(report.kind, 'html');
  assert.equal(report.source, '<h1>Totals</h1>');
  assert.equal(remote.seen.at(-1).path, '/reports/' + reportId);
  expired = true;
  await assert.rejects(open(5), /404/);
  await call('preferences', { changes: { researchTopic: 'new-topic' } });
  const seen = remote.seen.length;
  await assert.rejects(open(5), /original Meibook/);
  assert.equal(remote.seen.length, seen);
});

test('Meibook never resends either part of a telemetry or failed turn', async (t) => {
  const remote = await gateway(t, ({ req, res, body }) => {
    if (req.url === '/sessions') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ session_id: randomUUID() }));
    }
    if (body.question === 'Failed') return stream(res, [{ type: 'error' }]);
    const model = body.question === 'Telemetry' ? 'hardware-deterministic' : 'sample';
    stream(res, [{ type: 'meta', model }, { type: 'token', content: 'Demo answer' }, { type: 'done' }]);
  });
  const { call, until } = await api(t, { MEIAGENT_MEIBOOK_URL: remote.base });
  const { id: thread } = await call('newThread', { workspace: (await call('bootstrap')).initial });
  for (const text of ['Telemetry', 'Failed', 'Ordinary', 'Follow-up']) {
    await call('run', { thread, model: 'book:cctvai', text });
    await until(thread, (s) => !s.running);
  }
  assert.deepEqual(remote.seen[3].body.conversation_context, []);
  assert.deepEqual(
    remote.seen.at(-1).body.conversation_context.map((item) => item.content),
    ['Ordinary', 'Demo answer'],
  );
});

test('Meibook Work uploads only selected files and cleans them up even after a failed stream', async (t) => {
  const remote = await gateway(t, ({ req, res }) => {
    if (req.url === '/chat/attachments') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'demo-text' }));
    } else if (req.method === 'DELETE') {
      res.writeHead(204);
      res.end();
    } else stream(res, [{ type: 'error' }]);
  });
  const { call, until } = await api(t, { MEIAGENT_MEIBOOK_URL: remote.base });
  const workspace = (await call('bootstrap')).initial;
  const { id: thread } = await call('newThread', { workspace });
  const { id } = await call('attach', {
    thread,
    name: 'sample.txt',
    base64: Buffer.from('sample only').toString('base64'),
  });
  await call('run', { thread, model: 'book:work', text: 'Check attached file', attachments: [id] });
  const result = await until(thread, (s) => !s.running);
  assert.equal(result.messages.at(-1).meta.status, 'error');
  assert.match(remote.seen[0].body, /sample only/);
  assert.equal(remote.seen[1].path, '/work/stream');
  assert.equal(remote.seen[1].body.web_search, false);
  assert.deepEqual(remote.seen[1].body.attachment_ids, ['demo-text']);
  assert.equal(remote.seen[2].method, 'DELETE');
  assert.match(remote.seen[2].path, /^\/chat\/attachments\/demo-text\?/);
});
