import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { AppError, requireThat } from '../protocol/errors.mjs';

export function basicEnv() {
  const allowed = [
    'PATH',
    'Path',
    'LANG',
    'LC_ALL',
    'TMPDIR',
    'TEMP',
    'TMP',
    'SystemRoot',
    'WINDIR',
    'PATHEXT',
  ];
  return Object.fromEntries(
    allowed.filter((name) => process.env[name]).map((name) => [name, process.env[name]]),
  );
}

export async function command(ctx, { program, args }) {
  const allowed = ctx.commands || [];
  requireThat(
    allowed.includes(program) && isAbsolute(program),
    'Program is not on the configured list',
    403,
  );
  requireThat(!/\.(cmd|bat|ps1|vbs)$/i.test(program), 'Use a program that accepts direct arguments');
  const cwd = ctx.space.checkRoot();
  await ctx.approvals.decide(ctx, {
    kind: 'command',
    detail: JSON.stringify([program, ...args]),
    path: ctx.space.store.workspace(ctx.space.id).name,
  });
  ctx.signal.throwIfAborted();
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(60000)]);
  return await new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      env: basicEnv(),
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      shell: false,
      signal,
      killSignal: 'SIGKILL',
    });
    let bytes = 0,
      truncated = false;
    const data = [];
    function collect(chunk) {
      const remaining = 65536 - bytes;
      if (remaining > 0) data.push(chunk.subarray(0, remaining));
      bytes += chunk.length;
      if (bytes > 65536) truncated = true;
    }
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', () => reject(signal.reason || new AppError('Unable to run this program')));
    child.on('close', (code) => resolve({ code, output: Buffer.concat(data).toString(), truncated }));
  });
}
