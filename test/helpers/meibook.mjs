import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
    if (req.url.startsWith('/sources/preview?')) {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(readFileSync(new URL('../../apps/app/public/icon.png', import.meta.url)));
      return;
    }
    if (req.url === '/chat/attachments') return json({ id: 'file-1' });
    if (req.method === 'DELETE') return json({ ok: true });
    if (body.employee_id !== account.employee_id) return json({}, 403);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if (body.mode === 'research') {
      const sources = [
        {
          file: 'Guide & 流れ.pdf',
          page: 7,
          title: 'Instructions',
          source_scope: 'topic',
          has_page_preview: true,
        },
        { file: 'Index.pdf', page: 2, has_page_preview: false },
      ];
      res.write('data: ' + JSON.stringify({ type: 'sources', sources }) + '\n\n');
    }
    if (body.mode === 'qa') {
      const citations = [{ type: 'row', views: ['sample_checks'], keys: { row: [42] } }];
      res.write('data: ' + JSON.stringify({ type: 'meta', qa_metadata: { citations } }) + '\n\n');
    }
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
