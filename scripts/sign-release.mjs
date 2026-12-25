import fs from 'node:fs';
import { basename, resolve, join } from 'node:path';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { signingDomain } from '../packages/integrations/updates.mjs';
import { requireThat } from '../packages/protocol/errors.mjs';
import pkg from '../package.json' with { type: 'json' };

const [folder, ...entries] = process.argv.slice(2);
requireThat(
  folder && entries.length && process.env.MEIAGENT_SIGNING_KEY_FILE,
  'Usage: node scripts/sign-release.mjs DIRECTORY linux-x64=MeiAgent.AppImage ...',
);
const key = createPrivateKey(fs.readFileSync(process.env.MEIAGENT_SIGNING_KEY_FILE));
requireThat(key.asymmetricKeyType === 'ed25519', 'Provide an Ed25519 private key file');
const platforms = {};
for (const input of entries) {
  const [platform, name] = input.split('=');
  requireThat(
    /^(linux|win32|darwin)-(arm64|x64)$/.test(platform) && !platforms[platform],
    'Invalid or duplicate platform',
  );
  requireThat(
    basename(name) === name && /^MeiAgent[-.a-zA-Z0-9_]{1,120}$/.test(name),
    'Invalid file name',
  );
  const file = resolve(folder, name);
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  platforms[platform] = { name, size: fs.statSync(file).size, sha256: hash.digest('hex') };
}
const raw = Buffer.from(JSON.stringify({ version: pkg.version, platforms }, null, 2) + '\n');
const signature = sign(null, Buffer.concat([signingDomain, raw]), key);
fs.writeFileSync(join(folder, 'manifest.sig'), signature.toString('base64') + '\n', { flag: 'wx' });
fs.writeFileSync(join(folder, 'manifest.json'), raw, { flag: 'wx' });
