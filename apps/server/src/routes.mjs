import { basename } from 'node:path';
import { z } from 'zod';
import {
  Workspace,
  registerWorkspace,
  createWorkspace,
  fingerprint,
  validPath,
  MAX_FILE_SIZE,
  extension,
} from '../../../packages/workspace/files.mjs';
import { AppError, requireThat } from '../../../packages/protocol/errors.mjs';
import { preview, searchDocuments } from '../../../packages/documents/read.mjs';
import { editOffice } from '../../../packages/documents/office.mjs';
import { editWorkbook } from '../../../packages/workbook/sheets.mjs';
import { listModels } from '../../../packages/engine/model.mjs';
import { catalog, saveSkill, deleteSkill } from '../../../packages/skills/catalog.mjs';
import { registerServer, discover } from '../../../packages/integrations/mcp.mjs';
import { request } from '../../../packages/protocol/http.mjs';
import { bookModes, researchTopics } from '../../../packages/integrations/meibook.mjs';
import { readBookSource } from '../../../packages/integrations/meibook-sources.mjs';
import { historyScope } from '../../../packages/engine/context.mjs';

const word = z.string().trim().min(1).max(100);
const uuid = z.uuid();
const scalar = z.union([
  z.string().max(32767),
  z.number(),
  z.boolean(),
  z.null(),
  z.object({ formula: z.string().max(1000) }),
]);
const changeCell = z.object({
  sheet: z.string().min(1).max(31),
  address: z.string().max(10),
  value: scalar,
});
const changeText = z.object({
  find: z.string().min(1).max(5000),
  replace: z.string().max(10000),
  slide: z.number().int().positive().optional(),
});
function decodeFile(base64) {
  const bytes = Buffer.from(
    z
      .string()
      .max(34 * 1024 * 1024)
      .parse(base64),
    'base64',
  );
  requireThat(
    bytes.length > 0 && bytes.length <= MAX_FILE_SIZE,
    'Choose a non-empty file up to 24 MiB',
    413,
  );
  return bytes;
}
const edits = z
  .object({
    title: word.optional(),
    archived: z.boolean().optional(),
    pinned: z.boolean().optional(),
    draft: z.string().max(48000).optional(),
    composer: z
      .object({
        attachments: z.array(uuid).max(8),
        skillId: z.string().max(80).optional(),
        model: z.string().min(1).max(200),
        mode: z.enum(['ask', 'auto', 'read']),
      })
      .strict()
      .optional(),
    todos: z
      .array(z.object({ text: z.string().max(300), done: z.boolean() }))
      .max(50)
      .optional(),
  })
  .strict();
const range = z.object({
  start: z.number().int().positive().optional(),
  limit: z.number().int().min(1).max(1000).optional(),
  sheet: z.string().max(31).optional(),
  render: z.boolean().optional(),
});

async function deliverFeedback(db, url) {
  if (!url) return { delivered: 0 };
  let delivered = 0;
  for (const report of db.pendingFeedback()) {
    try {
      const response = await request(url, {
        body: report,
        timeout: 8000,
        headers: { 'Idempotency-Key': report.id },
      });
      await response.body?.cancel();
      db.sentFeedback(report.id);
      delivered++;
    } catch {
      break;
    }
  }
  return { delivered };
}
export function createRoutes({ settings, db, runs, native, commands, initial, updates }) {
  const appInfo = () => ({
    name: 'MeiAgent',
    version: updates.version,
    canPick: Boolean(native.pickFolder),
    canReveal: Boolean(native.reveal),
    canUpdate: updates.enabled,
    authRequired: Boolean(settings.gateway),
    unlocked: settings.unlocked,
  });
  const active = (id) => requireThat(!runs.working(id), 'Stop this task first', 409);
  const project = (id) => new Workspace(db, uuid.parse(id));
  const workspace = (id) => db.workspace(uuid.parse(id)).id;
  function unlocked() {
    return {
      ...appInfo(),
      settings: settings.view(),
      commands,
      workspaces: db.workspaces(),
      initial,
      threads: db.threads(),
      running: runs.active,
      bookModes,
      pendingFeedback: db.pendingFeedback().length,
    };
  }
  function file(args) {
    if (args.attachmentId) return db.attachment(uuid.parse(args.thread), uuid.parse(args.attachmentId));
    const space = project(args.workspace);
    if (args.version) {
      const version = db.version(space.id, uuid.parse(args.version));
      return { name: version.path, bytes: version.bytes };
    }
    return { name: args.path, bytes: space.read(args.path) };
  }
  async function bookFile(args) {
    const { message, index } = z
      .object({ message: uuid, index: z.number().int().min(0).max(79) })
      .strict()
      .parse(args.bookSource);
    const chat = runs.snapshot(uuid.parse(args.thread));
    const answer = chat.messages.find((item) => item.id === message && item.role === 'assistant');
    const meta = answer?.meta;
    const source = meta?.sources?.[index];
    requireThat(
      chat.thread.workspace === args.workspace &&
        meta?.model?.startsWith('book:') &&
        (source?.bookPage || source?.bookReport),
      'Meibook source unavailable',
      404,
    );
    // Resolve the server and the document from the original reply. A later sign-in
    // or a different topic must not send an old citation to a different service.
    const original = settings.current;
    function checkConnection() {
      requireThat(
        settings.unlocked && meta.scope === historyScope(meta, settings.current, settings.bookIdentity()),
        'Use the original Meibook connection, account and topic',
        403,
      );
    }
    checkConnection();
    const { headers } = await settings.bookAccess();
    checkConnection();
    const file = await readBookSource(original, headers, source);
    checkConnection();
    return file;
  }
  let changingAccount = false;
  async function changeAccount(operation) {
    requireThat(!changingAccount, 'Wait for sign-in to finish', 409);
    requireThat(!runs.active.length, 'Wait for active work to finish before changing settings', 409);
    changingAccount = true;
    try {
      return await operation();
    } finally {
      changingAccount = false;
    }
  }
  const operations = {
    bootstrap: () => unlocked(),
    preferences: ({ changes }) => changeAccount(() => settings.save(changes)),
    bookLogout: () => changeAccount(() => settings.bookLogout()),
    bookTopics: async ({ url }) => {
      requireThat(
        url && url === settings.current.meibookUrl,
        'Save the Meibook URL before listing topics',
      );
      const { headers } = await settings.bookAccess();
      return researchTopics(url, headers);
    },
    models: (args) => listModels(settings.trial(args)),
    project: ({ id }) => {
      const item = db.workspace(uuid.parse(id));
      return {
        workspace: item,
        notes: db.notes(id),
        skills: catalog(db, id),
        servers: db.get('mcp:' + id, []),
      };
    },
    pickFolder: async () => {
      requireThat(native.pickFolder, 'Use the desktop app to choose a system folder');
      const selected = await native.pickFolder();
      if (!selected) return null;
      return registerWorkspace(db, selected);
    },
    addProject: ({ name }) => createWorkspace(db, word.parse(name)),
    renameProject: ({ id, name }) => db.renameWorkspace(workspace(id), word.parse(name)),
    removeProject: ({ id }) => {
      requireThat(id !== initial, 'The default project is required');
      for (const thread of db.threads().filter((t) => t.workspace === id)) active(thread.id);
      db.removeWorkspace(workspace(id));
      return { ok: true };
    },
    thread: ({ id }) => runs.snapshot(uuid.parse(id)),
    newThread: ({ workspace: id, reuse }) => {
      workspace(id);
      if (reuse === true) {
        const empty = db
          .threads()
          .find(
            (item) =>
              item.workspace === id &&
              !item.archived &&
              !item.title &&
              !item.hasDraft &&
              !runs.working(item.id),
          );
        if (empty) return db.thread(empty.id);
      }
      return db.createThread(id);
    },
    editThread: ({ id, changes }) => {
      const update = edits.parse(changes);
      uuid.parse(id);
      if (update.archived) active(id);
      if (update.composer) for (const file of update.composer.attachments) db.attachmentInfo(id, file);
      return db.updateThread(id, update);
    },
    deleteThread: ({ id }) => {
      active(id);
      runs.revoke(id);
      db.deleteThread(uuid.parse(id));
      return { ok: true };
    },
    search: ({ workspace: id, query }) =>
      db.search(workspace(id), z.string().trim().max(300).parse(query)),
    run: (args) => {
      requireThat(!changingAccount, 'Wait for sign-in to finish', 409);
      return runs.send(args);
    },
    stop: ({ thread }) => runs.stop(uuid.parse(thread)),
    dequeue: ({ thread, id }) => runs.dequeue(uuid.parse(thread), uuid.parse(id)),
    restoreDraft: ({ thread, id }) => runs.restoreDraft(uuid.parse(thread), uuid.parse(id)),
    decide: (args) => runs.reply(args),
    revoke: ({ thread }) => {
      runs.revoke(uuid.parse(thread));
      return { ok: true };
    },
    attach: ({ thread, name, base64 }) => {
      validPath(name);
      requireThat(!name.includes('/') && name.length < 241, 'Invalid attachment name');
      return db.attach(uuid.parse(thread), name, decodeFile(base64));
    },
    detach: ({ thread, id }) => {
      active(thread);
      requireThat(
        !db.queue(thread).some((item) => item.attachments.includes(id)) &&
          !db.messages(thread).some((m) => m.meta.attachments?.some((a) => a.id === id)),
        'Attachment is used in the conversation',
      );
      db.detach(uuid.parse(thread), uuid.parse(id));
      return { ok: true };
    },
    list: ({ workspace, folder }) => project(workspace).list(folder),
    find: ({ workspace, query }) => searchDocuments(project(workspace), word.parse(query)),
    preview: async (args) => {
      if (args.bookSource) {
        const { name, bytes } = await bookFile(args);
        return preview(name, bytes);
      }
      const { name, bytes } = file(args);
      return preview(name, bytes, range.parse(args));
    },
    reveal: async ({ workspace, path, folder }) => {
      requireThat(native.reveal, 'Desktop only');
      const space = project(workspace);
      await native.reveal(path ? space.resolve(path, { folder: !!folder }) : space.checkRoot());
      return { ok: true };
    },
    createFolder: ({ workspace, path }) => {
      project(workspace).folder(path);
      return { path };
    },
    upload: ({ workspace, path, base64 }) => {
      validPath(path);
      requireThat(
        /\.(?:txt|log|md|csv|tsv|xlsx|docx|pptx|pdf|png|gif|jpe?g|webp|json|xml|html?|svg|css|py|[cm]?[jt]sx?)$/i.test(
          path,
        ),
        'Unsupported file type',
      );
      return project(workspace).write(path, decodeFile(base64), null);
    },
    fileInfo: ({ workspace, path }) => {
      const data = project(workspace).read(path);
      return { path, sha256: fingerprint(data), size: data.length };
    },
    changeOffice: ({ workspace, path, expected, change, copy }) => {
      const space = project(workspace);
      const raw = space.read(path);
      requireThat(fingerprint(raw) === expected, 'Review the current file first', 409);
      const ext = extension(path);
      requireThat(['.xlsx', '.docx', '.pptx'].includes(ext), 'Choose a supported Office file');
      let bytes,
        count = 1;
      if (ext === '.xlsx') {
        const { sheet, address, value } = changeCell.parse(change);
        bytes = editWorkbook(raw, { sheet, changes: [{ address, value }] });
      } else {
        ({ bytes, count } = editOffice(raw, ext.slice(1), [changeText.parse(change)]));
      }
      return { ...space.write(copy ? space.unused(path) : path, bytes, copy ? null : expected), count };
    },
    history: ({ workspace: id, path }) => db.history(workspace(id), path),
    restore: ({ workspace, id, expected }) =>
      project(workspace).restore(uuid.parse(id), expected ?? null),
    trash: ({ workspace, path, expected }) => project(workspace).trash(path, expected),
    move: ({ workspace, path, destination, expected }) =>
      project(workspace).move(path, destination, expected),
    saveText: ({ workspace, path, content, expected }) => {
      requireThat(
        !/\.(?:docx|pptx|xlsx|pdf|gif|jpe?g|png|webp|cmd|js|bat|ps1)$/i.test(path),
        'Use the appropriate file editor',
      );
      return project(workspace).write(
        path,
        Buffer.from(z.string().max(1000000).parse(content)),
        expected ?? null,
      );
    },
    saveNote: ({ workspace: id, content }) =>
      db.remember(workspace(id), z.string().trim().min(1).max(800).parse(content)),
    forget: ({ workspace: id, id: note }) => db.forget(workspace(id), uuid.parse(note)),
    saveSkill: ({ workspace: id, skill }) => saveSkill(db, workspace(id), skill),
    deleteSkill: ({ workspace: id, id: skill }) => deleteSkill(db, workspace(id), uuid.parse(skill)),
    registerServer: ({ workspace: id, server }) => registerServer(db, workspace(id), server),
    removeServer: ({ workspace: id, id: server }) => {
      const key = 'mcp:' + workspace(id);
      return db.set(
        key,
        db.get(key, []).filter((item) => item.id !== server),
      );
    },
    discover: ({ workspace: id, id: server }) => {
      const space = project(id);
      const selected = db.get('mcp:' + id, []).find((s) => s.id === server);
      requireThat(selected && settings.current.mcp, 'Enable MCP and choose a server');
      return discover(selected, space, AbortSignal.timeout(45000));
    },
    feedback: async ({ content }) => {
      if (content) db.enqueueFeedback(z.string().trim().min(1).max(6000).parse(content));
      const result = await deliverFeedback(db, settings.current.feedbackUrl);
      return { ...result, pending: db.pendingFeedback().length };
    },
    checkUpdate: () => updates.check(),
    downloadUpdate: () => updates.download(),
    logout: async () => {
      requireThat(!changingAccount, 'Wait for sign-in to finish', 409);
      await runs.stopAll();
      return changeAccount(() => settings.logout());
    },
  };
  return {
    async call(op, args) {
      if (op === 'bootstrap' && !settings.unlocked) return appInfo();
      if (op === 'loginRequest') return settings.requestLogin(args.email);
      if (op === 'loginVerify') return settings.verifyLogin(args.code);
      requireThat(settings.unlocked, 'Sign in to continue', 401);
      if (!Object.hasOwn(operations, op)) throw new AppError('Unknown operation', 404);
      return operations[op](args);
    },
    download(args) {
      requireThat(settings.unlocked, 'Sign in to continue', 401);
      const { name, bytes } = file(args);
      return { name: basename(name), bytes, sha256: fingerprint(bytes) };
    },
  };
}
