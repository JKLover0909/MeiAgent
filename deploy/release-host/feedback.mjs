import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import { AppError, requireThat } from '../../packages/protocol/errors.mjs';

const message = z.strictObject({
  id: z.uuid(),
  created: z.number().int().nonnegative(),
  content: z.string().trim().min(1).max(6000),
});

export function inbox(path, directory) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  requireThat(
    realpathSync(dirname(path)) !== realpathSync(directory),
    'Use a separate directory for feedback',
  );
  const db = new DatabaseSync(resolve(path));
  db.exec('PRAGMA busy_timeout=5000');
  db.exec(
    'CREATE TABLE IF NOT EXISTS feedback (id TEXT PRIMARY KEY, created INTEGER NOT NULL, received INTEGER NOT NULL, content TEXT NOT NULL) STRICT',
  );
  const find = db.prepare('SELECT created,content FROM feedback WHERE id=?');
  const insert = db.prepare(
    'INSERT INTO feedback(id,created,received,content) VALUES (?,?,?,?) ON CONFLICT(id) DO NOTHING',
  );
  return {
    async receive(req) {
      requireThat(
        req.headers['content-type']?.split(';')[0] === 'application/json',
        'JSON required',
        415,
      );
      const parts = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        requireThat(size <= 40000, 'Feedback too large', 413);
        parts.push(part);
      }
      let body;
      try {
        body = message.parse(JSON.parse(Buffer.concat(parts).toString('utf8')));
      } catch {
        throw new AppError('Invalid feedback');
      }
      requireThat(req.headers['idempotency-key'] === body.id, 'Expected a matching feedback ID');
      const inserted = insert.run(body.id, body.created, Date.now(), body.content).changes === 1;
      if (!inserted) {
        const stored = find.get(body.id);
        requireThat(
          stored?.created === body.created && stored?.content === body.content,
          'ID already used',
          409,
        );
      }
      return inserted;
    },
    close() {
      db.close();
    },
  };
}

export function* reports(path) {
  const db = new DatabaseSync(resolve(path), { readOnly: true });
  try {
    yield* db.prepare('SELECT id,created,received,content FROM feedback ORDER BY received,id').iterate();
  } finally {
    db.close();
  }
}
