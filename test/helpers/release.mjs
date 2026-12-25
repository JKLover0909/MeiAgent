import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { startReleaseHost } from '../../deploy/release-host/server.mjs';

export const project = resolve(import.meta.dirname, '../..');
export async function demoRelease(t) {
  const root = mkdtempSync(join(tmpdir(), 'meiagent-release-'));
  const directory = join(root, 'release');
  mkdirSync(directory);
  const feedbackFile = join(root, 'private', 'inbox.sqlite');
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const keyFile = join(root, 'test.pem');
  writeFileSync(keyFile, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
  const name = 'MeiAgent-linux.AppImage';
  const body = Buffer.from('Demonstration installer');
  writeFileSync(join(directory, name), body);
  writeFileSync(join(directory, 'MeiAgent-windows.exe'), body);
  writeFileSync(join(directory, 'private.txt'), 'Unlisted content');
  const sign = () =>
    execFileSync(
      process.execPath,
      ['scripts/sign-release.mjs', directory, 'linux-x64=' + name, 'win32-x64=MeiAgent-windows.exe'],
      { cwd: project, env: { ...process.env, MEIAGENT_SIGNING_KEY_FILE: keyFile }, stdio: 'pipe' },
    );
  let host;
  t.after(async () => {
    await host?.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  sign();
  const key = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  const options = { directory, publicKey: key, feedbackFile };
  host = await startReleaseHost(options);
  return { directory, body, name, key, feedbackFile, sign, options, origin: host.origin };
}
