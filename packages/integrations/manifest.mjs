import { createPublicKey, verify } from 'node:crypto';
import { requireThat } from '../protocol/errors.mjs';

export const signingDomain = Buffer.from('MeiAgent release v1\n');
export const maxInstaller = 1024 ** 3;
export function checkInstaller(platform, name) {
  const extensions = { linux: ['.AppImage', '.deb'], win32: ['.exe'], darwin: ['.dmg'] }[
    platform.split('-')[0]
  ];
  requireThat(
    extensions?.some((ext) => name.endsWith(ext)),
    'Installer extension does not match its platform',
  );
}
const versionFormat = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;

export function releaseKey(encoded) {
  const key = createPublicKey({ key: Buffer.from(encoded, 'base64'), format: 'der', type: 'spki' });
  requireThat(key.asymmetricKeyType === 'ed25519', 'Use an Ed25519 release key');
  return key;
}

export function checkManifest(manifest) {
  requireThat(
    typeof manifest?.version === 'string' && versionFormat.test(manifest.version),
    'Invalid release version',
  );
  const entries = Object.entries(manifest.platforms ?? {});
  requireThat(entries.length > 0 && entries.length <= 6, 'Expected a release package');
  const seen = new Set();
  for (const [platform, payload] of entries) {
    requireThat(/^(linux|win32|darwin)-(arm64|x64)$/.test(platform), 'Invalid platform');
    requireThat(
      typeof payload?.name === 'string' &&
        /^MeiAgent[-.a-zA-Z0-9_]{1,120}$/.test(payload.name) &&
        !seen.has(payload.name.toLowerCase()) &&
        Number.isSafeInteger(payload.size) &&
        payload.size > 0 &&
        payload.size <= maxInstaller &&
        typeof payload.sha256 === 'string' &&
        /^[a-f0-9]{64}$/.test(payload.sha256),
      'Invalid update package',
    );
    seen.add(payload.name.toLowerCase());
  }
  return manifest;
}

export function verifiedManifest(raw, signature, key) {
  requireThat(raw.length <= 128000 && signature.length <= 512, 'Release manifest too large');
  requireThat(
    verify(
      null,
      Buffer.concat([signingDomain, raw]),
      key,
      Buffer.from(signature.toString().trim(), 'base64'),
    ),
    'Update signature check failed',
  );
  return checkManifest(JSON.parse(raw));
}

export function newer(candidate, current) {
  requireThat(versionFormat.test(candidate) && versionFormat.test(current), 'Invalid release version');
  const remote = candidate.split('.').map(Number);
  const installed = current.split('.').map(Number);
  const i = remote.findIndex((part, index) => part !== installed[index]);
  return i >= 0 && remote[i] > installed[i];
}
