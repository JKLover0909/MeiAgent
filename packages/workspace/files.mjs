import fs from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, parse, relative, sep } from 'node:path';
import { homedir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { AppError, requireThat } from '../protocol/errors.mjs';

export const MAX_FILE_SIZE = 24 * 1024 * 1024;
const excluded =
  /^(?:\.|node_modules$|__pycache__$|~\$|\.?ssh$|id_rsa|credentials?(?:[-_.]|$)|token\.json|secrets?(?:[-_.]|$)|desktop\.ini$|thumbs\.db$)|\.(?:key|pem|p12|pfx|der|ovpn|sqlite3?|db|kdbx|lnk|url|exe|dll|msi|sys|com|scr|hta|reg|docm|xlsm|pptm|jar|chm|cpl|vbs|wsf|scf)$/i;
const reserved = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;
const active =
  /\.(?:sh|fish|zsh|bash|bat|cmd|ps1|js|jsx|tsx?|mjs|cjs|py|rb|php|rs|go|html?|svg|java|cpp|c|vba|desktop|service)$/i;
const isBelow = (root, file) => {
  const path = relative(root, file);
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
};
export const fingerprint = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const isActive = (file) => active.test(file);
export const extension = (file) => extname(file).toLowerCase();

export function registerWorkspace(store, directory, name) {
  const root = fs.realpathSync(directory);
  const profile = fs.realpathSync(store.profile);
  requireThat(
    fs.statSync(root).isDirectory() && root !== homedir() && root !== parse(root).root,
    'Choose a specific project folder',
  );
  requireThat(
    !isBelow(root, profile) && !isBelow(profile, root),
    'Choose a folder separate from the private profile',
  );
  requireThat(
    !root.split(sep).some((p) => /^\.(?:git|ssh|aws|gnupg|config|kube)$/i.test(p)),
    'Protected directory',
  );
  return store.addWorkspace(root, name || basename(root));
}

export function createWorkspace(store, name) {
  validPath(name);
  requireThat(!name.includes('/'), 'Enter one folder name');
  const profile = fs.realpathSync(store.profile);
  const directory = join(dirname(profile), basename(profile) + '-projects');
  if (!info(directory)) fs.mkdirSync(directory, { mode: 0o700 });
  requireThat(
    info(directory).isDirectory() && fs.realpathSync(directory) === directory,
    'Project container unavailable',
  );
  const root = join(directory, name);
  requireThat(!info(root), 'A folder with that name already exists', 409);
  fs.mkdirSync(root, { mode: 0o700 });
  return registerWorkspace(store, root);
}

export function validPath(path) {
  requireThat(
    typeof path === 'string' && path.length > 0 && path.length < 900 && !isAbsolute(path),
    'Use a relative file name',
  );
  requireThat(!/^attachment\/[a-f\d-]{36}(?:\/|$)/i.test(path), 'Choose a workspace path for this file');
  for (const part of path.split('/')) {
    requireThat(
      part &&
        !excluded.test(part) &&
        !reserved.test(part) &&
        !/[\\:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]|[. ]$/.test(part),
      'Protected or invalid path',
    );
  }
  return path;
}

function info(file) {
  const stats = fs.lstatSync(file, { throwIfNoEntry: false });
  requireThat(!stats || !stats.isSymbolicLink(), 'Links are outside the workspace policy');
  return stats;
}

export class Workspace {
  constructor(store, id) {
    this.store = store;
    this.id = id;
    this.root = store.workspace(id).root;
    this.checkRoot();
  }
  checkRoot() {
    requireThat(
      info(this.root)?.isDirectory() && fs.realpathSync(this.root) === this.root,
      'Project folder unavailable',
    );
    return this.root;
  }
  resolve(path, { createParents = false, folder = false } = {}) {
    this.checkRoot();
    const parts = validPath(path).split('/');
    let file = this.root;
    for (const [index, part] of parts.entries()) {
      file = join(file, part);
      const stat = info(file);
      if (index === parts.length - 1 && !folder) {
        requireThat(!stat || (stat.isFile() && stat.nlink === 1), 'Expected a regular file');
      } else if (!stat && createParents) {
        fs.mkdirSync(file, { mode: 0o700 });
      } else {
        requireThat(stat?.isDirectory(), 'Choose an existing directory', 404);
      }
    }
    return file;
  }
  folder(name) {
    return this.resolve(name, { folder: true, createParents: true });
  }
  list(folder = '', limit = 1000) {
    const absolute = folder ? this.resolve(folder, { folder: true }) : this.checkRoot();
    const files = [];
    for (const item of fs.readdirSync(absolute, { withFileTypes: true })) {
      if (files.length >= limit) break;
      if (item.isSymbolicLink() || !(item.isFile() || item.isDirectory())) continue;
      try {
        const path = validPath(folder ? folder + '/' + item.name : item.name);
        const stat = info(join(absolute, item.name));
        if (!stat || (item.isFile() && stat.nlink !== 1)) continue;
        files.push({
          path,
          name: item.name,
          folder: item.isDirectory(),
          size: stat.size,
          modified: Math.trunc(stat.mtimeMs),
        });
      } catch (error) {
        if (!(error instanceof AppError) && !['EACCES', 'ENOENT', 'EPERM'].includes(error.code))
          throw error;
      }
    }
    return files.sort(
      (a, b) =>
        Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, 'vi', { numeric: true }),
    );
  }
  walk(limit = 2000) {
    const queue = [''],
      files = [];
    for (let i = 0; i < queue.length && i < 250 && files.length < limit; i++) {
      for (const item of this.list(queue[i])) {
        if (item.folder) queue.push(item.path);
        else files.push(item);
        if (files.length >= limit) break;
      }
    }
    return files;
  }
  read(path, limit = MAX_FILE_SIZE) {
    const file = this.resolve(path);
    const descriptor = fs.openSync(
      file,
      fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0),
    );
    try {
      const stat = fs.fstatSync(descriptor);
      requireThat(
        stat.isFile() && stat.nlink === 1 && stat.size <= limit,
        'Select a smaller regular file',
        413,
      );
      requireThat(fs.realpathSync(file) === file, 'File changed during read', 409);
      const data = fs.readFileSync(descriptor);
      requireThat(data.length <= limit, 'File grew during read', 413);
      return data;
    } finally {
      fs.closeSync(descriptor);
    }
  }
  current(path) {
    try {
      return this.read(path);
    } catch (error) {
      if (
        error.code === 'ENOENT' ||
        (error.status === 404 && error.message === 'Choose an existing directory')
      )
        return null;
      throw error;
    }
  }
  unused(path) {
    const ext = extname(path);
    const stem = path.slice(0, path.length - ext.length);
    for (let i = 1; i < 1000; i++) {
      const candidate = stem + ' (' + i + ')' + ext;
      if (!this.current(candidate)) return candidate;
    }
    throw new AppError('Choose another file name');
  }
  write(path, data, expected = null) {
    const bytes = Buffer.from(data);
    requireThat(bytes.length <= MAX_FILE_SIZE, 'File exceeds 24 MiB', 413);
    const file = this.resolve(path, { createParents: true });
    const previous = this.current(path);
    const digest = previous ? fingerprint(previous) : null;
    requireThat(
      digest === expected,
      'This file changed. Review its current version.',
      409,
      'file_changed',
    );
    const temp = join(dirname(file), '.meiagent-' + randomUUID() + '.tmp');
    const flags = fs.constants.O_EXCL | fs.constants.O_CREAT | fs.constants.O_WRONLY;
    const fd = fs.openSync(temp, flags, previous ? info(file).mode & 0o777 : 0o600);
    try {
      try {
        fs.writeFileSync(fd, bytes);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      this.resolve(path);
      if (previous) {
        requireThat(
          fingerprint(this.read(path)) === expected,
          'The file changed before save',
          409,
          'file_changed',
        );
        this.store.snapshot(this.id, path, previous);
        fs.renameSync(temp, file);
      } else {
        fs.linkSync(temp, file);
      }
    } finally {
      fs.rmSync(temp, { force: true });
    }
    return { path, size: bytes.length, sha256: fingerprint(bytes) };
  }
  move(path, destination, expected) {
    const from = this.resolve(path);
    const to = this.resolve(destination, { createParents: true });
    const bytes = this.read(path);
    requireThat(fingerprint(bytes) === expected, 'File changed before move', 409);
    fs.linkSync(from, to);
    try {
      fs.unlinkSync(from);
    } catch (error) {
      fs.unlinkSync(to);
      throw error;
    }
    return { path: destination, from: path, size: bytes.length };
  }
  trash(path, expected) {
    const bytes = this.read(path);
    requireThat(fingerprint(bytes) === expected, 'File changed before removal', 409);
    const id = this.store.snapshot(this.id, path, bytes, 'trash');
    fs.unlinkSync(this.resolve(path));
    return { path, id, removed: true };
  }
  restore(id, expected) {
    const entry = this.store.version(this.id, id);
    const target =
      entry.kind === 'trash' && this.current(entry.path) ? this.unused(entry.path) : entry.path;
    const saved = this.write(target, entry.bytes, entry.kind === 'trash' ? null : expected);
    if (entry.kind === 'trash') this.store.discard(this.id, id);
    return saved;
  }
}
