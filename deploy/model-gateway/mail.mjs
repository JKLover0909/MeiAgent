import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { requireThat } from '../../packages/protocol/errors.mjs';

export function mailDelivery(from, program = '/usr/sbin/sendmail') {
  const sender = z.email().parse(from);
  requireThat(isAbsolute(program), 'Use an absolute path to the mail program');
  return async (email, code) => {
    const message = [
      'From: MeiAgent <' + sender + '>',
      'To: ' + z.email().parse(email),
      'Subject: MeiAgent sign-in code',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: 8bit',
      '',
      code,
      '',
      'Mã đăng nhập MeiAgent của bạn có hiệu lực trong 10 phút.',
      'Your MeiAgent sign-in code is valid for 10 minutes.',
      'MeiAgent のログインコードは10分間有効です。',
      '',
    ].join('\r\n');
    const child = spawn(program, ['-i', '-t'], {
      stdio: ['pipe', 'ignore', 'ignore'],
      timeout: 8000,
      env: { PATH: process.env.PATH },
    });
    const closed = once(child, 'close');
    child.stdin.on('error', () => child.kill());
    child.stdin.end(message);
    const [status] = await closed;
    requireThat(status === 0, 'Email delivery unavailable', 503);
  };
}
