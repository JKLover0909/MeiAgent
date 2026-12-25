import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { api } from './helpers/http.mjs';
import { demoRelease, project } from './helpers/release.mjs';
import { startReleaseHost } from '../deploy/release-host/server.mjs';
import { Updates } from '../packages/integrations/updates.mjs';
import { reports } from '../deploy/release-host/feedback.mjs';

test('the signed release host and update client share a manifest and serve only listed installers', async (t) => {
  const { origin, key, directory, sign, name, body, options } = await demoRelease(t);
  assert.throws(sign);
  const get = (route, options) => fetch(origin + route, options);
  const home = await get('/', { headers: { 'accept-language': 'ja-JP' } });
  assert.equal(home.url, origin + '/ja/');
  assert.match(await home.text(), /デスクトップ版/);
  for (const lang of ['vi', 'en', 'ja']) {
    const html = await (
      await get('/' + lang + '/', { headers: { 'user-agent': 'Desktop Linux x86_64' } })
    ).text();
    assert(html.includes('lang="' + lang + '"'));
    assert(html.includes('href="/' + name + '"'));
    assert.equal((await get('/workspace-' + lang + '.png')).headers.get('content-type'), 'image/png');
  }
  assert.equal((await get('/private.txt')).status, 404);
  assert.equal((await get('/inbox.sqlite')).status, 404);
  assert.equal((await get('/feedback')).status, 404);
  const head = await get('/' + name, { method: 'HEAD' });
  assert.equal(head.headers.get('content-length'), String(body.length));
  const chunk = await get('/' + name, { headers: { range: 'bytes=2-6' } });
  assert.equal(chunk.status, 206);
  assert.equal(await chunk.text(), body.toString().slice(2, 7));
  const tail = await get('/' + name, { headers: { range: 'bytes=-6' } });
  assert.equal(await tail.text(), body.toString().slice(-6));
  assert.equal((await get('/' + name, { headers: { range: 'bytes=300-500' } })).status, 416);
  const updates = new Updates({
    profile: join(dirname(directory), 'client'),
    platform: 'linux-x64',
    version: '0.0.0',
    env: { MEIAGENT_UPDATE_URL: origin, MEIAGENT_UPDATE_PUBLIC_KEY: key },
    notify: () => {},
  });
  const saved = await updates.download();
  assert.deepEqual(readFileSync(saved.file), body);
  writeFileSync(join(directory, name), 'changed');
  assert.equal((await get('/' + name)).status, 503);
  await assert.rejects(startReleaseHost(options), /size/);
  writeFileSync(join(directory, name), Buffer.alloc(body.length));
  await assert.rejects(startReleaseHost(options), /checksum/);
  writeFileSync(join(directory, 'manifest.sig'), 'invalid');
  await assert.rejects(startReleaseHost(options), /signature/);
});

test('feedback is opt-in, deduplicated across retries and exportable only as a local operation', async (t) => {
  const { origin, feedbackFile } = await demoRelease(t);
  const { call } = await api(t);
  assert.equal((await call('feedback', { content: 'Improve the preview' })).pending, 1);
  assert.deepEqual([...reports(feedbackFile)], []);
  await call('preferences', { changes: { feedbackUrl: origin + '/feedback' } });
  assert.deepEqual(await call('feedback', {}), { delivered: 1, pending: 0 });
  const [{ id, created, content }] = [...reports(feedbackFile)];
  const post = async (body, key = id) =>
    fetch(origin + '/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
  const report = { id, created, content };
  assert.equal((await post(report)).status, 200);
  assert.equal((await post({ ...report, content: 'different' })).status, 409);
  assert.equal((await post(report, randomUUID())).status, 400);
  assert.equal((await post({ ...report, content: 'a'.repeat(6001) })).status, 400);
  const output = execFileSync(process.execPath, ['scripts/export-feedback.mjs'], {
    cwd: project,
    env: { ...process.env, MEIAGENT_FEEDBACK_DB: feedbackFile },
    encoding: 'utf8',
  });
  assert.deepEqual(
    [JSON.parse(output)],
    Array.from(reports(feedbackFile), (row) => ({ ...row })),
  );
});
