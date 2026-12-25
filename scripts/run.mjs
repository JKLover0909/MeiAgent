import { spawn } from 'node:child_process';
import { build } from 'vite';
import { createRequire } from 'node:module';

if (process.argv[2] !== 'built') await build({ root: 'apps/app' });
if (process.argv[2] === 'web') {
  await import('../apps/server/src/start.mjs');
} else {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const electron = createRequire(import.meta.url)('electron');
  const child = spawn(electron, ['.'], { stdio: 'inherit', env });
  child.on('exit', (code) => {
    process.exitCode = code ?? 1;
  });
}
