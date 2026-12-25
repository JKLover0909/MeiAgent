import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { requireThat } from '../../../packages/protocol/errors.mjs';

const schema = `
  PRAGMA foreign_keys=ON;
  PRAGMA journal_mode=WAL;
  PRAGMA busy_timeout=3000;
  CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY, root TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS threads (
    id TEXT PRIMARY KEY,
    workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    title TEXT NOT NULL, pinned INTEGER DEFAULT 0, archived INTEGER DEFAULT 0,
    created INTEGER NOT NULL, updated INTEGER NOT NULL, draft TEXT NOT NULL DEFAULT '',
    todos TEXT NOT NULL DEFAULT '[]', composer TEXT
  );
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY, thread TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    role TEXT NOT NULL, content TEXT NOT NULL, meta TEXT NOT NULL, created INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_message_thread ON messages(thread,created);
  CREATE INDEX IF NOT EXISTS idx_message_request ON messages(json_extract(meta,'$.request')) WHERE role='user';
  CREATE TABLE IF NOT EXISTS outbox (
    id TEXT PRIMARY KEY, thread TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    payload TEXT NOT NULL, review INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_outbox_thread ON outbox(thread);
  CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY, thread TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    name TEXT NOT NULL, bytes BLOB NOT NULL, created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS versions (
    id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    path TEXT NOT NULL, kind TEXT NOT NULL, bytes BLOB NOT NULL, created INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_versions ON versions(workspace,path,created);
  CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    content TEXT NOT NULL, created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS feedback (
    id TEXT PRIMARY KEY, content TEXT NOT NULL, created INTEGER NOT NULL, delivered INTEGER
  );
`;

export class Store {
  constructor(profile) {
    mkdirSync(profile, { recursive: true, mode: 0o700 });
    this.profile = profile;
    this.db = new DatabaseSync(join(profile, 'meiagent.sqlite'));
    this.db.exec(schema);
    if (
      !this.db
        .prepare('PRAGMA table_info(threads)')
        .all()
        .some((col) => col.name === 'composer')
    ) {
      this.db.exec('ALTER TABLE threads ADD COLUMN composer TEXT');
    }
    this.db.exec(
      "UPDATE messages SET meta=json_set(meta, '$.status', 'interrupted') WHERE json_extract(meta, '$.status')='working'",
    );
    this.pauseQueue();
  }
  close() {
    this.db.close();
  }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const value = fn();
      this.db.exec('COMMIT');
      return value;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  get(name, fallback) {
    const record = this.db.prepare('SELECT value FROM settings WHERE name=?').get(name);
    return record ? JSON.parse(record.value) : fallback;
  }
  set(name, value) {
    this.db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(name, JSON.stringify(value));
    return value;
  }
  workspaces() {
    return this.db.prepare('SELECT * FROM workspaces ORDER BY created').all();
  }
  workspace(id) {
    const record = this.db.prepare('SELECT * FROM workspaces WHERE id=?').get(id);
    requireThat(record, 'Unknown workspace', 404);
    return record;
  }
  addWorkspace(root, name) {
    this.db
      .prepare('INSERT OR IGNORE INTO workspaces VALUES (?,?,?,?)')
      .run(randomUUID(), root, name, Date.now());
    return this.db.prepare('SELECT * FROM workspaces WHERE root=?').get(root);
  }
  renameWorkspace(id, name) {
    this.db.prepare('UPDATE workspaces SET name=? WHERE id=?').run(name, id);
    return this.workspace(id);
  }
  removeWorkspace(id) {
    requireThat(this.workspaces().length > 1, 'Keep at least one workspace');
    this.transaction(() => {
      for (const thread of this.threads().filter((t) => t.workspace === id))
        this.clearThreadSettings(thread.id);
      this.db.prepare('DELETE FROM workspaces WHERE id=?').run(id);
      this.db
        .prepare('DELETE FROM settings WHERE name IN (?,?,?)')
        .run('access:' + id, 'skills:' + id, 'mcp:' + id);
    });
  }
  threads() {
    return this.db
      .prepare(
        `SELECT id, workspace, title, pinned, archived, created, updated,
      CASE WHEN draft<>'' OR json_array_length(composer,'$.attachments')>0
        OR EXISTS(SELECT 1 FROM outbox WHERE thread=threads.id) THEN 1 ELSE 0 END AS hasDraft
      FROM threads ORDER BY pinned DESC, updated DESC, rowid DESC`,
      )
      .all();
  }
  thread(id) {
    const record = this.db.prepare('SELECT * FROM threads WHERE id=?').get(id);
    requireThat(record, 'Unknown conversation', 404);
    return { ...record, todos: JSON.parse(record.todos), composer: JSON.parse(record.composer) };
  }
  createThread(workspace, title = '') {
    this.workspace(workspace);
    const id = randomUUID(),
      now = Date.now();
    this.db
      .prepare('INSERT INTO threads (id,workspace,title,created,updated) VALUES (?,?,?,?,?)')
      .run(id, workspace, title, now, now);
    return this.thread(id);
  }
  updateThread(id, changes) {
    const info = { ...this.thread(id), ...changes };
    this.db
      .prepare(
        'UPDATE threads SET title=?, pinned=?, archived=?, draft=?, todos=?, composer=? WHERE id=?',
      )
      .run(
        info.title,
        Number(info.pinned),
        Number(info.archived),
        info.draft,
        JSON.stringify(info.todos),
        JSON.stringify(info.composer),
        id,
      );
    return this.thread(id);
  }
  deleteThread(id) {
    this.transaction(() => {
      this.db.prepare('DELETE FROM threads WHERE id=?').run(id);
      this.clearThreadSettings(id);
    });
  }
  clearThreadSettings(id) {
    this.db
      .prepare('DELETE FROM settings WHERE name=? OR name LIKE ?')
      .run('thread:' + id, 'book:' + id + ':%');
  }
  hasRequest(id) {
    return !!(
      this.db.prepare('SELECT 1 FROM outbox WHERE id=?').get(id) ||
      this.db
        .prepare("SELECT 1 FROM messages WHERE role='user' AND json_extract(meta,'$.request')=?")
        .get(id)
    );
  }
  enqueue(payload) {
    this.transaction(() => {
      this.db
        .prepare('INSERT INTO outbox (id,thread,payload) VALUES (?,?,?)')
        .run(payload.id, payload.thread, JSON.stringify(payload));
      this.updateThread(payload.thread, {
        draft: '',
        composer: { mode: payload.mode, model: payload.model, attachments: [] },
      });
    });
  }
  queue(thread) {
    // Interruptions prepend, regular follow-ups append. A paused entry can only
    // be restored to the editor by the user, never by the execution loop.
    return this.db
      .prepare(
        `SELECT payload,review FROM outbox WHERE thread=?
      ORDER BY review, CASE WHEN json_extract(payload,'$.interrupt') THEN -rowid ELSE rowid END`,
      )
      .all(thread)
      .map((row) => ({ ...JSON.parse(row.payload), review: Boolean(row.review) }));
  }
  dequeue(thread, id) {
    const result = this.db.prepare('DELETE FROM outbox WHERE id=? AND thread=?').run(id, thread);
    requireThat(result.changes, 'Queued message not found', 404);
  }
  clearQueue(thread) {
    this.db.prepare('DELETE FROM outbox WHERE thread=? AND review=0').run(thread);
  }
  pauseQueue(thread) {
    if (thread) this.db.prepare('UPDATE outbox SET review=1 WHERE thread=?').run(thread);
    else this.db.prepare('UPDATE outbox SET review=1 WHERE review=0').run();
  }
  restoreDraft(thread, id) {
    return this.transaction(() => {
      const current = this.thread(thread);
      requireThat(
        !current.archived && !current.draft && !current.composer?.attachments?.length,
        'Clear the current draft before restoring another one',
        409,
      );
      const item = this.queue(thread).find((entry) => entry.id === id && entry.review);
      requireThat(item, 'Pending draft not found', 404);
      const { text, model, attachments, skillId } = item;
      const files = attachments.map((file) => this.attachmentInfo(thread, file));
      const mode = item.mode === 'read' ? 'read' : 'ask';
      this.updateThread(thread, { draft: text, composer: { model, mode, attachments, skillId } });
      this.dequeue(thread, id);
      return { text, model, mode, skillId, attachments: files };
    });
  }
  addMessage(thread, role, content, meta = {}) {
    const id = randomUUID(),
      created = Date.now();
    this.db
      .prepare('INSERT INTO messages VALUES (?,?,?,?,?,?)')
      .run(id, thread, role, content, JSON.stringify(meta), created);
    this.db.prepare('UPDATE threads SET updated=? WHERE id=?').run(created, thread);
    return { id, thread, role, content, meta, created };
  }
  updateMessage(id, content, meta) {
    this.db
      .prepare('UPDATE messages SET content=?, meta=? WHERE id=?')
      .run(content, JSON.stringify(meta), id);
  }
  messages(thread) {
    return this.db
      .prepare('SELECT * FROM messages WHERE thread=? ORDER BY rowid')
      .all(thread)
      .map((row) => ({ ...row, meta: JSON.parse(row.meta) }));
  }
  search(workspace, query, scope = null) {
    return this.db
      .prepare(
        `SELECT t.id, CASE WHEN ? IS NULL THEN t.title ELSE '' END AS title, t.archived,
      substr(m.content,max(1, instr(lower(m.content),lower(?))-45),170) AS snippet
      FROM threads t LEFT JOIN messages m ON t.id=m.thread WHERE t.workspace=?
      AND (? IS NULL OR json_extract(m.meta, '$.scope') = ?)
      AND (instr(lower(m.content), lower(?)) OR (? IS NULL AND instr(lower(t.title),lower(?))))
      GROUP BY t.id ORDER BY t.updated DESC LIMIT 50`,
      )
      .all(scope, query, workspace, scope, scope, query, scope, query);
  }
  attach(thread, name, bytes) {
    this.thread(thread);
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO attachments VALUES (?,?,?,?,?)')
      .run(id, thread, name, bytes, Date.now());
    return { id, name, size: bytes.length };
  }
  attachmentInfo(thread, id) {
    const row = this.db
      .prepare('SELECT id,name,length(bytes) AS size FROM attachments WHERE id=? AND thread=?')
      .get(id, thread);
    requireThat(row, 'Attachment expired or belongs to another conversation', 404);
    return row;
  }
  attachment(thread, id) {
    const row = this.db.prepare('SELECT * FROM attachments WHERE id=? AND thread=?').get(id, thread);
    requireThat(row, 'Attachment expired or belongs to another conversation', 404);
    return { ...row, bytes: Buffer.from(row.bytes) };
  }
  detach(thread, id) {
    const { composer } = this.thread(thread);
    if (composer?.attachments.includes(id)) {
      this.updateThread(thread, {
        composer: { ...composer, attachments: composer.attachments.filter((file) => file !== id) },
      });
    }
    this.db.prepare('DELETE FROM attachments WHERE id=? AND thread=?').run(id, thread);
  }
  notes(workspace) {
    return this.db
      .prepare('SELECT id,content,created FROM notes WHERE workspace=? ORDER BY rowid DESC')
      .all(workspace);
  }
  remember(workspace, content) {
    this.db
      .prepare('INSERT INTO notes VALUES (?,?,?,?)')
      .run(randomUUID(), workspace, content, Date.now());
    return this.notes(workspace);
  }
  forget(workspace, id) {
    this.db.prepare('DELETE FROM notes WHERE id=? AND workspace=?').run(id, workspace);
    return this.notes(workspace);
  }
  snapshot(workspace, path, bytes, kind = 'version') {
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO versions VALUES (?,?,?,?,?,?)')
      .run(id, workspace, path, kind, bytes, Date.now());
    if (kind === 'version') {
      this.db
        .prepare(
          `DELETE FROM versions WHERE id IN (
        SELECT id FROM versions WHERE workspace=? AND path=? AND kind='version'
        ORDER BY rowid DESC LIMIT -1 OFFSET 12)`,
        )
        .run(workspace, path);
    }
    return id;
  }
  history(workspace, path) {
    const filter = path ? "kind='version' AND path=?" : "kind='trash'";
    return this.db
      .prepare(
        `SELECT id,path,kind,length(bytes) size,created FROM versions
      WHERE workspace=? AND ${filter} ORDER BY rowid DESC`,
      )
      .all(workspace, ...(path ? [path] : []));
  }
  version(workspace, id) {
    const row = this.db.prepare('SELECT * FROM versions WHERE workspace=? AND id=?').get(workspace, id);
    requireThat(row, 'Version not found', 404);
    return { ...row, bytes: Buffer.from(row.bytes) };
  }
  discard(workspace, id) {
    this.db.prepare('DELETE FROM versions WHERE workspace=? AND id=?').run(workspace, id);
  }
  enqueueFeedback(content) {
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO feedback(id,content,created) VALUES(?,?,?)')
      .run(id, content, Date.now());
    return id;
  }
  pendingFeedback() {
    return this.db
      .prepare(
        'SELECT id,content,created FROM feedback WHERE delivered IS NULL ORDER BY created LIMIT 25',
      )
      .all();
  }
  sentFeedback(id) {
    this.db.prepare('UPDATE feedback SET delivered=? WHERE id=?').run(Date.now(), id);
  }
}
