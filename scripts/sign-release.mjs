import fs from 'node:fs';
import { basename, resolve, join } from 'node:path';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import {
  signingDomain,
  checkManifest,
  checkInstaller,
  maxInstaller,
} from '../packages/integrations/manifest.mjs';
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
const targets = ['manifest.json', 'manifest.sig'].map((name) => join(folder, name));
requireThat(
  targets.every((file) => !fs.existsSync(file)),
  'Use a new release directory for each signing run',
);
for (const input of entries) {
  const [platform, name, extra] = input.split('=');
  requireThat(name && extra === undefined, 'Use platform=filename');
  requireThat(
    /^(linux|win32|darwin)-(arm64|x64)$/.test(platform) && !platforms[platform],
    'Invalid or duplicate platform',
  );
  requireThat(
    basename(name) === name && /^MeiAgent[-.a-zA-Z0-9_]{1,120}$/.test(name),
    'Invalid file name',
  );
  const file = resolve(folder, name);
  checkInstaller(platform, name);
  const info = fs.lstatSync(file);
  requireThat(info.isFile() && info.size > 0 && info.size <= maxInstaller, 'Invalid installer');
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  platforms[platform] = { name, size: info.size, sha256: hash.digest('hex') };
}
const raw = Buffer.from(
  JSON.stringify(checkManifest({ version: pkg.version, platforms }), null, 2) + '\n',
);
const signature = sign(null, Buffer.concat([signingDomain, raw]), key);
fs.writeFileSync(targets[1], signature.toString('base64') + '\n', { flag: 'wx' });
try {
  fs.writeFileSync(targets[0], raw, { flag: 'wx' });
} catch (error) {
  fs.rmSync(targets[1], { force: true });
  throw error;
}
