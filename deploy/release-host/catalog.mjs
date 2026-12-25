import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile, open } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { requireThat } from '../../packages/protocol/errors.mjs';
import { checkInstaller, releaseKey, verifiedManifest } from '../../packages/integrations/manifest.mjs';

async function readSmall(path, max) {
  const stat = await lstat(path);
  requireThat(stat.isFile() && stat.size <= max, 'Invalid manifest file');
  return readFile(path);
}

export async function loadCatalog(directory, publicKey) {
  const raw = await readSmall(join(directory, 'manifest.json'), 128000);
  const signature = await readSmall(join(directory, 'manifest.sig'), 512);
  const manifest = verifiedManifest(raw, signature, releaseKey(publicKey));
  const packages = new Map();
  for (const [platform, item] of Object.entries(manifest.platforms)) {
    checkInstaller(platform, item.name);
    const path = join(directory, item.name);
    const stat = await lstat(path);
    requireThat(stat.isFile() && stat.size === item.size, 'Unexpected installer size or type');
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    requireThat(hash.digest('hex') === item.sha256, 'Installer checksum mismatch');
    packages.set('/' + item.name, { ...item, platform, path, stat });
  }
  return { manifest, raw, signature, packages };
}

function byteRange(header, length) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(length - Number(match[2]), 0);
  const end = match[1] && match[2] ? Math.min(length - 1, Number(match[2])) : length - 1;
  return start <= end && start < length ? { start, end } : null;
}

export async function sendInstaller(req, res, item) {
  const etag = '"' + item.sha256 + '"';
  const partial = req.headers.range && (!req.headers['if-range'] || req.headers['if-range'] === etag);
  const range = partial ? byteRange(req.headers.range, item.size) : { start: 0, end: item.size - 1 };
  if (!range) {
    res.writeHead(416, { 'Content-Range': 'bytes */' + item.size });
    return res.end();
  }
  const file = await open(item.path, 'r');
  try {
    const current = await file.stat();
    requireThat(
      ['dev', 'ino', 'ctimeMs', 'mtimeMs', 'size'].every((key) => current[key] === item.stat[key]),
      'Release changed. Reload the release host.',
      503,
    );
    const { start, end } = range;
    const headers = {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="' + item.name + '"',
      'Content-Length': end - start + 1,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
      ETag: etag,
    };
    if (partial) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + item.size;
    res.writeHead(partial ? 206 : 200, headers);
    if (req.method === 'HEAD') return res.end();
    await pipeline(file.createReadStream({ start, end, autoClose: false }), res);
  } finally {
    await file.close();
  }
}
