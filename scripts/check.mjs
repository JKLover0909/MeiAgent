import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
function run(...args) {
  const result = spawnSync(process.execPath, args, { cwd: root, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const source = ['apps', 'packages', 'scripts', 'test', 'deploy', 'packaging'].flatMap((dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(
      (file) =>
        file.isFile() &&
        file.name.endsWith('.mjs') &&
        !/(^|[\\/])(dist|node_modules)($|[\\/])/.test(file.parentPath),
    )
    .map((file) => resolve(file.parentPath, file.name)),
);
for (const file of source) run('--check', file);
const lock = readFileSync('pnpm-lock.yaml', 'utf8');
if (/(?:^|[\s/@'"])open(?:work|code)(?:[.\-\/:@'"]|$)/im.test(lock))
  throw Error('Unexpected engine dependency in lockfile');
console.log('Checked', source.length, 'JavaScript modules and the dependency lockfile');
run('node_modules/typescript/bin/tsc', '-p', 'apps/app/tsconfig.json', '--noEmit');
run(
  '--test',
  ...readdirSync('test')
    .filter((file) => file.endsWith('.test.mjs'))
    .map((file) => 'test/' + file),
);
run('scripts/build.mjs');
