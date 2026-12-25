import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gateway, api } from './helpers/http.mjs';
import { signingDomain } from '../packages/integrations/updates.mjs';

test('Release manifest and package are checked independently before a download becomes available', async (t) => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const artifact = Buffer.from('Sample installer bytes');
  const name = 'MeiAgent-sample.bin';
  const sha256 = createHash('sha256').update(artifact).digest('hex');
  const manifest = Buffer.from(
    JSON.stringify({
      version: '99.10.0',
      platforms: { [process.platform + '-' + process.arch]: { name, sha256, size: artifact.length } },
    }),
  );
  const signature = sign(null, Buffer.concat([signingDomain, manifest]), privateKey).toString('base64');
  let valid = false,
    correct = false;
  const remote = await gateway(t, ({ req, res }) => {
    if (req.url === '/manifest.json') res.end(manifest);
    else if (req.url === '/manifest.sig') res.end(valid ? signature : '');
    else if (req.url === '/' + name) res.end(correct ? artifact : Buffer.alloc(artifact.length));
    else {
      res.writeHead(404);
      res.end();
    }
  });
  const { call, folder } = await api(t, {
    MEIAGENT_UPDATE_URL: remote.base,
    MEIAGENT_UPDATE_PUBLIC_KEY: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
  });
  const target = join(dirname(folder), 'data', 'updates', '99.10.0', name);
  await assert.rejects(call('checkUpdate'), /signature/);
  valid = true;
  const info = await call('checkUpdate');
  assert.equal(info.version, '99.10.0');
  assert.equal(info.available, true);
  await assert.rejects(call('downloadUpdate'), /verification/);
  assert(!existsSync(target));
  correct = true;
  const saved = await call('downloadUpdate');
  assert.equal(saved.file, target);
  assert.deepEqual(readFileSync(target), artifact);
});
