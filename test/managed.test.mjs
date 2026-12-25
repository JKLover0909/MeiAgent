import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { accounts } from '../deploy/model-gateway/accounts.mjs';
import { Settings } from '../apps/server/src/settings.mjs';
import { api } from './helpers/http.mjs';
import { fixture } from './helpers/fixture.mjs';
import { managed } from './helpers/managed.mjs';

test('The managed gateway delivers one code, supplies a model and streams a file task through the app', async (t) => {
  const { env, mailbox, email, seen } = await managed(t);
  const { call, folder, until } = await api(t, env);
  assert.equal((await call('bootstrap')).unlocked, false);
  await call('loginRequest', { email });
  assert.equal(mailbox.length, 1);
  assert.equal(mailbox[0].to, email);
  assert.match(mailbox[0].code, /^\d{6}$/);
  await call('loginVerify', { code: mailbox[0].code });
  const ready = await call('bootstrap');
  assert.equal(ready.settings.account, email);
  assert.deepEqual(ready.settings.models, ['sample-agent']);
  assert.deepEqual(await call('models'), ['sample-agent']);
  writeFileSync(join(folder, 'sample.txt'), '25 boxes');
  const { id: thread } = await call('newThread', { workspace: ready.initial });
  await call('run', { model: 'sample-agent', thread, text: 'Read sample.txt' });
  const answer = (await until(thread, (state) => !state.running)).messages.at(-1);
  assert.equal(answer.meta.status, 'done');
  assert.equal(answer.content, 'The sample contains 25 boxes.');
  assert.equal(answer.meta.sources[0].label, 'sample.txt');
  assert.equal(seen.length, 2);
  assert.equal(seen[0].body.model, 'sample-agent');
  assert.match(seen[1].body.messages.at(-1).content, /25 boxes/);
  assert(!JSON.stringify(seen).includes(email));
  assert.deepEqual(await call('logout'), { ok: true });
  assert.equal((await call('bootstrap')).unlocked, false);
});

test('A failed delivery can be retried and the session survives a gateway restart until logout', async (t) => {
  const { root } = fixture(t);
  const email = 'team@example.org';
  const mailbox = [];
  let working = false;
  let current = Date.now();
  const options = {
    now: () => current,
    emails: [email],
    database: join(root, 'sessions.sqlite'),
    sendCode: async (to, code) => {
      if (!working) throw Error('Offline');
      mailbox.push({ to, code });
    },
  };
  const first = accounts(options);
  await assert.rejects(first.request({ email }), /delivery/);
  working = true;
  const { nonce } = await first.request({ email });
  const { token } = first.verify({ email, nonce, code: mailbox[0].code });
  const header = 'Bearer ' + token;
  assert.equal(first.authenticate(header).email, email);
  first.close();
  const second = accounts(options);
  try {
    const user = second.authenticate(header);
    assert.equal(user.email, email);
    second.logout(user.hash);
    assert.throws(() => second.authenticate(header), /Sign in/);
    current += 60000;
    const next = await second.request({ email });
    current += 600000;
    assert.throws(() => second.verify({ email, nonce: next.nonce, code: mailbox[1].code }), /new code/);
  } finally {
    second.close();
  }
});

test('Local managed credentials and the account indicator expire with the server session', (t) => {
  const { db } = fixture(t);
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
  const settings = new Settings(db, { env: { MEIAGENT_AUTH_URL: 'https://auth.example.org' } });
  let locked = false;
  settings.onExpire = () => {
    locked = true;
  };
  settings.acceptAccount({ email: 'team@example.org', expiresAt: 3000, models: ['demo'] }, 'example');
  assert.equal(settings.unlocked, true);
  t.mock.timers.tick(2001);
  assert.equal(locked, true);
  assert.equal(settings.unlocked, false);
  assert.equal(settings.view().account, null);
  assert.equal(settings.key(), '');
});
