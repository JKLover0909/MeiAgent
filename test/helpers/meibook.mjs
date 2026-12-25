import { randomUUID } from 'node:crypto';
import { gateway } from './http.mjs';

export async function bookService(t) {
  const password = randomUUID();
  const cookie = 'employee_session_dev=' + randomUUID();
  const csrf = randomUUID();
  let account;
  const remote = await gateway(t, ({ req, res, body }) => {
    function json(data, status = 200) {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    }
    const isAuth =
      req.headers['x-requested-with'] === 'employee-password-auth' && req.headers.origin === remote.base;
    if (req.url === '/auth/password/login') {
      if (!isAuth || body.password !== password) return json({}, 401);
      account = { email: body.email, employee_id: 'demo-' + body.email.split('@')[0] };
      res.setHeader('Set-Cookie', [
        'unrelated=other; Path=/',
        cookie + '; HttpOnly; Path=/; SameSite=Strict',
      ]);
      return json({
        ...account,
        csrf_token: csrf,
        employee: { initial_password: body.email.startsWith('first@') },
      });
    }
    if (!account || req.headers.cookie !== cookie) return json({}, 401);
    if (req.url === '/auth/password/session') return json(account);
    if (req.url === '/auth/password/logout') {
      if (!isAuth || req.headers['x-csrf-token'] !== csrf) return json({}, 403);
      account = null;
      res.writeHead(204).end();
      return;
    }
    if (req.url === '/research/topics')
      return json({
        allow_all: true,
        topics: [
          {
            id: 'demo',
            label_vi: 'Tài liệu mẫu',
            label_ja: 'サンプル',
            ready: true,
            files: ['unused.pdf'],
          },
          { id: 'pending', ready: false },
        ],
      });
    if (req.url === '/sessions') return json({ session_id: randomUUID() });
    if (req.url === '/chat/attachments') return json({ id: 'file-1' });
    if (req.method === 'DELETE') return json({ ok: true });
    if (body.employee_id !== account.employee_id) return json({}, 403);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end('data: {"type":"token","content":"Demo result"}\n\ndata: {"type":"done"}\n\n');
  });
  return {
    ...remote,
    password,
    cookie,
    csrf,
    expire: () => {
      account = null;
    },
    active: () => Boolean(account),
  };
}
