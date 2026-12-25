import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { build } from 'vite';
import { createRequire } from 'node:module';

async function startDesktop() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const electron = createRequire(import.meta.url)('electron');
  const child = spawn(electron, ['.'], { stdio: ['inherit', 'inherit', 'pipe'], env });
  let sandboxFailure = false;
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (line) => {
    if (process.platform === 'linux' && /FATAL:.*(?:SUID sandbox helper|No usable sandbox)/i.test(line)) {
      sandboxFailure = true;
    } else {
      process.stderr.write(line);
    }
  });
  const [code] = await once(child, 'close');
  if (code !== 0 && sandboxFailure) {
    console.warn('Electron sandbox unavailable. Open the local link to use MeiAgent in your browser.');
    await import('../apps/server/src/start.mjs');
    return;
  }
  process.exitCode = code ?? 1;
}

if (process.argv[2] !== 'built') await build({ root: 'apps/app' });
const headless = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
if (process.argv[2] === 'web' || headless) {
  await import('../apps/server/src/start.mjs');
} else {
  await startDesktop();
}
