import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { endpoint, readBody, request } from '../protocol/http.mjs';
import { requireThat } from '../protocol/errors.mjs';

import { newer, verifiedManifest, releaseKey } from './manifest.mjs';
export { signingDomain } from './manifest.mjs';

export class Updates {
  constructor({ profile, env, version, notify, platform = process.platform + '-' + process.arch }) {
    this.profile = profile;
    this.version = version;
    this.notify = notify;
    this.platform = platform;
    this.enabled = Boolean(env.MEIAGENT_UPDATE_URL && env.MEIAGENT_UPDATE_PUBLIC_KEY);
    if (this.enabled) {
      this.base = endpoint(env.MEIAGENT_UPDATE_URL);
      this.key = releaseKey(env.MEIAGENT_UPDATE_PUBLIC_KEY);
    }
  }
  async check() {
    requireThat(this.enabled, 'Update feed is not configured');
    const raw = await readBody(await request(this.base + '/manifest.json', { timeout: 12000 }), 128000);
    const signature = await readBody(await request(this.base + '/manifest.sig', { timeout: 12000 }), 512);
    const manifest = verifiedManifest(raw, signature, this.key);
    const available = newer(manifest.version, this.version);
    if (!available) return { available: false, version: this.version };
    const payload = manifest.platforms?.[this.platform];
    requireThat(payload, 'Update package not available for this platform');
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
