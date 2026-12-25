import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import fs from 'node:fs';

export function createVault(profile, storage) {
  if (!storage.isEncryptionAvailable()) return undefined;
  if (process.platform === 'linux' && storage.getSelectedStorageBackend?.() === 'basic_text')
    return undefined;
  const path = (origin) => join(profile, createHash('sha256').update(origin).digest('hex') + '.vault');
  fs.mkdirSync(profile, { recursive: true, mode: 0o700 });
  return {
    get(origin) {
      try {
        return storage.decryptString(fs.readFileSync(path(origin)));
      } catch {
        return '';
      }
    },
    set(origin, secret) {
      const file = path(origin);
      const temp = file + '.' + randomUUID();
      try {
        fs.writeFileSync(temp, storage.encryptString(secret), { mode: 0o600, flag: 'wx' });
        fs.renameSync(temp, file);
      } finally {
        fs.rmSync(temp, { force: true });
      }
    },
    remove(origin) {
      fs.rmSync(path(origin), { force: true });
    },
  };
}
