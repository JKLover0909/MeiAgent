import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, linkSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from './helpers/fixture.mjs';
import { registerWorkspace } from '../packages/workspace/files.mjs';

test('new files are exclusive, version restore is reversible and trash keeps collisions', (t) => {
  const { space, db } = fixture(t);
  const first = space.write('reports/sales.txt', 'Q1');
  assert.throws(() => space.write(first.path, 'wrong'), /changed/);
  const second = space.write(first.path, 'Q2', first.sha256);
  const [prior] = db.history(space.id, first.path);
  const saved = space.restore(prior.id, second.sha256);
  assert.equal(space.read(first.path).toString(), 'Q1');
  assert.equal(db.history(space.id, first.path).length, 2);
  const moved = space.move(first.path, 'past/sales.txt', saved.sha256);
  assert.equal(space.current(first.path), null);
  const trash = space.trash(moved.path, saved.sha256);
  space.write(moved.path, 'Q3');
  assert.equal(space.restore(trash.id).path, 'past/sales (1).txt');
  assert.equal(space.read(moved.path).toString(), 'Q3');
  assert.deepEqual(db.history(space.id), []);
});

test('workspace rejects traversal, profiles, symlinks and hardlinks', (t) => {
  const { space, root, db } = fixture(t);
  for (const path of [
    '../private',
    '/etc/item',
    'a/../../secret',
    '..\\x',
    'A:foo',
    '.env',
    'sub/.git/config',
    'a./x',
    'CON',
    'x.PEM',
    'a//b',
  ]) {
    assert.throws(() => space.write(path, 'x'));
  }
  assert.throws(() => registerWorkspace(db, root), /private profile/);
  const outside = join(root, 'outside.txt');
  writeFileSync(outside, 'private');
  symlinkSync(root, join(space.root, 'sub'), 'junction');
  linkSync(outside, join(space.root, 'alias'));
  assert.throws(() => space.read('sub/outside.txt'));
  assert.throws(() => space.write('sub/test.txt', 'x'));
  assert.throws(() => space.read('alias'));
  assert.deepEqual(space.walk(), []);
});
