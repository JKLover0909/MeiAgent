import fs from 'node:fs';
import { createPublicKey, verify, createHash, randomUUID } from 'node:crypto';
import { join, basename } from 'node:path';
import { endpoint, readBody, request } from '../protocol/http.mjs';
import { requireThat } from '../protocol/errors.mjs';

export const signingDomain = Buffer.from('MeiAgent release v1\n');

function newer(candidate, current) {
  const valid = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
  requireThat(valid.test(candidate) && valid.test(current), 'Invalid release version');
  const remote = candidate.split('.').map(Number),
    installed = current.split('.').map(Number);
  const i = remote.findIndex((part, index) => part !== installed[index]);
  return i >= 0 && remote[i] > installed[i];
}
export class Updates {
  constructor({ profile, env, version, notify, platform = process.platform + '-' + process.arch }) {
    this.profile = profile;
    this.version = version;
    this.notify = notify;
    this.platform = platform;
    this.enabled = Boolean(env.MEIAGENT_UPDATE_URL && env.MEIAGENT_UPDATE_PUBLIC_KEY);
    if (this.enabled) {
      this.base = endpoint(env.MEIAGENT_UPDATE_URL);
      this.key = createPublicKey({
        key: Buffer.from(env.MEIAGENT_UPDATE_PUBLIC_KEY, 'base64'),
        format: 'der',
        type: 'spki',
      });
      requireThat(this.key.asymmetricKeyType === 'ed25519', 'Use an Ed25519 release key');
    }
  }
  async check() {
    requireThat(this.enabled, 'Update feed is not configured');
    const raw = await readBody(await request(this.base + '/manifest.json', { timeout: 12000 }), 128000);
    const signature = await readBody(await request(this.base + '/manifest.sig', { timeout: 12000 }), 512);
    requireThat(
      verify(
        null,
        Buffer.concat([signingDomain, raw]),
        this.key,
        Buffer.from(signature.toString().trim(), 'base64'),
      ),
      'Update signature check failed',
    );
    const manifest = JSON.parse(raw);
    const available = newer(manifest.version, this.version);
    if (!available) return { available: false, version: this.version };
    const payload = manifest.platforms?.[this.platform];
    requireThat(
      payload &&
        /^MeiAgent[-.a-zA-Z0-9_]{1,120}$/.test(payload.name) &&
        basename(payload.name) === payload.name &&
        Number.isSafeInteger(payload.size) &&
        payload.size > 0 &&
        payload.size <= 1024 ** 3 &&
        /^[a-f0-9]{64}$/.test(payload.sha256),
      'Update package not available for this platform',
    );
    return {
      available,
      version: manifest.version,
      name: payload.name,
      size: payload.size,
      sha256: payload.sha256,
    };
  }
  async download() {
    requireThat(!this.busy, 'Download already in progress');
    this.busy = true;
    try {
      const item = await this.check();
      requireThat(item.available, 'Already up to date');
      const directory = join(this.profile, 'updates', item.version);
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
      const file = join(directory, item.name);
      const temp = join(directory, '.' + randomUUID());
      const response = await request(this.base + '/' + item.name, {
        timeout: 900000,
        accept: 'application/octet-stream',
      });
      const hash = createHash('sha256');
      let length = 0,
        progress = -1;
      try {
        const fd = fs.openSync(temp, 'wx', 0o600);
        try {
          for await (const chunk of response.body) {
            length += chunk.length;
            requireThat(length <= item.size, 'Unexpected update size');
            hash.update(chunk);
            fs.writeFileSync(fd, chunk);
            const percent = Math.floor((length * 100) / item.size);
            if (progress !== percent) {
              progress = percent;
              this.notify({ type: 'download', percent });
            }
          }
          fs.fsyncSync(fd);
        } finally {
          fs.closeSync(fd);
        }
        requireThat(
          length === item.size && hash.digest('hex') === item.sha256,
          'Downloaded package failed verification',
        );
        fs.renameSync(temp, file);
        return { ...item, file };
      } finally {
        fs.rmSync(temp, { force: true });
      }
    } finally {
      this.busy = false;
    }
  }
}
