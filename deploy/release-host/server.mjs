import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AppError } from '../../packages/protocol/errors.mjs';
import { loadCatalog, sendInstaller } from './catalog.mjs';
import { inbox } from './feedback.mjs';
import { downloadPage, languages } from '../../packaging/download-page/page.mjs';

const project = resolve(import.meta.dirname, '../..');
const assets = [
  ['/icon.png', 'image/png', 'apps/app/public/icon.png'],
  ['/style.css', 'text/css; charset=utf-8', 'packaging/download-page/style.css'],
  [
    '/inter.woff2',
    'font/woff2',
    'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  ],
  [
    '/vi.woff2',
    'font/woff2',
    'node_modules/@fontsource-variable/inter/files/inter-vietnamese-wght-normal.woff2',
  ],
  ['/font-license.txt', 'text/plain; charset=utf-8', 'node_modules/@fontsource-variable/inter/LICENSE'],
  ...languages.map((lang) => [
    '/workspace-' + lang + '.png',
    'image/png',
    'packaging/download-page/workspace-' + lang + '.png',
  ]),
];

function serve(req, res, status, contentType, bytes) {
  res.writeHead(status, { 'Content-Type': contentType, 'Content-Length': Buffer.byteLength(bytes) });
  res.end(req.method === 'HEAD' ? undefined : bytes);
}

export async function startReleaseHost({ directory, publicKey, port = 0, feedbackFile }) {
  const catalog = await loadCatalog(directory, publicKey);
  const staticFiles = new Map(
    assets.map(([route, type, path]) => [route, [type, readFileSync(resolve(project, path))]]),
  );
  staticFiles.set('/manifest.json', ['application/json', catalog.raw]);
  staticFiles.set('/manifest.sig', ['text/plain', catalog.signature]);
  const feedback = feedbackFile ? inbox(feedbackFile, directory) : null;

  const server = createServer({ requestTimeout: 30000 }, async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    const plain = (code, message) => serve(req, res, code, 'text/plain; charset=utf-8', message);
    try {
      const path = req.url.split('?')[0];
      if (path === '/feedback' && req.method === 'POST' && feedback) {
        const inserted = await feedback.receive(req);
        return serve(req, res, inserted ? 201 : 200, 'application/json', '{"ok":true}');
      }
      if (!['GET', 'HEAD'].includes(req.method)) return plain(405, 'Method not allowed');
      if (path === '/') {
        const lang = req.headers['accept-language']?.toLowerCase().slice(0, 2);
        res.writeHead(302, {
          Location: '/' + (languages.includes(lang) ? lang : 'vi') + '/',
          Vary: 'Accept-Language',
        });
        return res.end();
      }
      const lang = languages.find((l) => path === '/' + l + '/');
      if (lang)
        return serve(
          req,
          res,
          200,
          'text/html; charset=utf-8',
          downloadPage(lang, catalog.manifest, req.headers['user-agent']),
        );
      if (staticFiles.has(path)) return serve(req, res, 200, ...staticFiles.get(path));
      const installer = catalog.packages.get(path);
      if (installer) return await sendInstaller(req, res, installer);
      return plain(404, 'Not found');
    } catch (err) {
      if (res.headersSent) return res.destroy();
      return err instanceof AppError ? plain(err.status, err.message) : plain(500, 'Request failed');
    }
  });
  try {
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
  } catch (error) {
    feedback?.close();
    throw error;
  }
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    async close() {
      if (server.listening) await new Promise((resolve) => server.close(resolve));
      feedback?.close();
    },
  };
}
