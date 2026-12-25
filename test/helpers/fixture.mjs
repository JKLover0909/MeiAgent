import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../../apps/server/src/store.mjs';
import { Workspace, registerWorkspace } from '../../packages/workspace/files.mjs';

export function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'meiagent-test-'));
  const profile = join(root, 'profile'),
    folder = join(root, 'work');
  mkdirSync(folder);
  const db = new Store(profile);
  t.after(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const workspace = registerWorkspace(db, folder);
  const space = new Workspace(db, workspace.id);
  const thread = db.createThread(space.id);
  return { root, db, space, thread, profile, folder };
}
