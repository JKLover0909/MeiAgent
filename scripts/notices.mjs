import fs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import pkg from '../package.json' with { type: 'json' };

// Include the distributed browser modules as well as the dependencies shipped by Electron.
const browser = [
  '@fontsource-variable/inter',
  'react',
  'react-dom',
  'react-markdown',
  'remark-gfm',
  'dompurify',
  'three',
  'lucide-react',
];
const root = resolve(import.meta.dirname, '..');
const visited = new Set();
const records = new Map();
const read = (file) => fs.readFileSync(file, 'utf8');
function directory(parent, name) {
  for (let dir = parent; ; dir = dirname(dir)) {
    const path = join(dir, 'node_modules', name);
    if (fs.existsSync(join(path, 'package.json'))) return fs.realpathSync(path);
    if (dir === root || dirname(dir) === dir) return;
  }
}
function collect(dir) {
  if (visited.has(dir)) return;
  visited.add(dir);
  const info = JSON.parse(read(join(dir, 'package.json')));
  const id = info.name + '@' + info.version;
  const license =
    typeof info.license === 'string' ? info.license : info.license?.type || 'See license files';
  const extra = info.name === 'pdfjs-dist' ? ['standard_fonts', 'iccs', 'wasm'] : [];
  const paths = ['', ...extra].flatMap((folder) => {
    const base = join(dir, folder);
    if (!fs.existsSync(base)) return [];
    return fs
      .readdirSync(base, { withFileTypes: true })
      .filter(
        (file) =>
          file.isFile() &&
          /^(?:licen[cs]e|copying|notice|authors|copyright|third[-_]party[-_]licen[cs]e)(?:[._-].*)?$/i.test(
            file.name,
          ),
      )
      .map((file) => join(base, file.name));
  });
  const texts = paths.map((file) => read(file).trim());
  const author = typeof info.author === 'string' ? info.author : info.author?.name;
  if (!texts.length && author) texts.push('Author: ' + author);
  records.set(id, { license, texts });
  const optional = info.optionalDependencies || {};
  for (const name of Object.keys({ ...info.dependencies, ...optional })) {
    const child = directory(dir, name);
    if (child) collect(child);
    else if (!(name in optional)) throw Error('Missing ' + name + ' required by ' + id);
  }
}
for (const name of [...Object.keys(pkg.dependencies), ...browser]) {
  const path = directory(root, name);
  if (!path) throw Error('Install ' + name + ' before building.');
  collect(path);
}
const out = [
  'MeiAgent · Third-party components',
  'The desktop package also includes the Electron and Chromium notices supplied with their binaries.',
];
const texts = new Map();
const counts = {};
for (const [id, info] of [...records.entries()].sort(([a], [b]) => a.localeCompare(b, 'en'))) {
  counts[info.license] = (counts[info.license] || 0) + 1;
  out.push(id + ' · ' + info.license);
  for (const text of info.texts) {
    if (!texts.has(text)) texts.set(text, []);
    texts.get(text).push(id);
  }
}
for (const [text, ids] of texts) out.push('\n' + '='.repeat(70), ids.join(', '), '', text);
const result = out.join('\n') + '\n';
fs.writeFileSync(join(root, 'THIRD_PARTY_NOTICES.txt'), result);
console.log('Third-party notices:', records.size, 'packages', counts);
