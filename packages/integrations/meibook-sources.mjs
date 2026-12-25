import { z } from 'zod';
import { endpoint, request, readBody } from '../protocol/http.mjs';
import { requireThat } from '../protocol/errors.mjs';

const reports = new Set(['hr_executive_report', 'wms_executive_report', 'cctvai_report', 'mes_report']);
const documentModes = new Set(['research', 'mkac']);
const documentName = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[^/\\\0-\x1f]+$/)
  .refine((name) => name !== '.' && name !== '..');
const pageNumber = z.number().int().positive().max(1_000_000);

function citation(item, mode) {
  const file = item.file ?? item.filename;
  const page = Number(item.page ?? item.page_number);
  const collection = mode === 'work' ? item.mode : mode;
  // The Work endpoint returns collection names but can omit the preview flag.
  const sharedPage =
    documentModes.has(collection) &&
    (!item.mode || item.mode === collection) &&
    (item.source_scope == null || item.source_scope === 'topic') &&
    (item.has_page_preview === true ||
      (mode === 'work' && item.has_page_preview == null && item.source_scope === 'topic')) &&
    !item.url &&
    item.type !== 'database' &&
    documentName.safeParse(file).success &&
    pageNumber.safeParse(page).success;
  if (sharedPage) return { label: file, location: String(page), external: true, bookPage: collection };
  return {
    label: String(file || item.title || item.source || item.document || 'Meibook').slice(0, 200),
    location: String(item.page ?? item.page_number ?? item.url ?? '').slice(0, 160),
    external: true,
  };
}

function qualitySources(items) {
  const results = [];
  for (const item of items.slice(0, 25)) {
    if (!['row', 'sql', 'semantic'].includes(item?.type)) continue;
    const views = new Set(Array.isArray(item.views) ? item.views : []);
    if (Array.isArray(item.chunks)) {
      for (const part of item.chunks) views.add(part?.source_view);
    }
    for (const name of views) {
      if (typeof name !== 'string' || !/^[\p{L}\p{N}_.$-]{1,100}$/u.test(name)) continue;
      results.push({ label: 'QA · ' + name, location: item.type.toUpperCase(), external: true });
      if (results.length === 25) return results;
    }
  }
  return results;
}

export function bookSources(event, mode) {
  if (event?.type === 'meta' && mode === 'qa' && Array.isArray(event.qa_metadata?.citations))
    return qualitySources(event.qa_metadata.citations);
  if (event?.type === 'artifact' && reports.has(event.artifact_type)) {
    const report = event.artifact;
    if (!z.uuid().safeParse(report?.id).success) return [];
    return [
      {
        label: String(report.title || 'Meibook').slice(0, 200),
        location: 'HTML',
        external: true,
        bookReport: report.id,
      },
    ];
  }
  const items =
    event?.type === 'sources' ? event.sources : event?.type === 'citations' ? event.citations : null;
  if (!Array.isArray(items)) return [];
  return items
    .slice(0, 25)
    .filter((item) => item && typeof item === 'object')
    .map((item) => citation(item, mode));
}

export async function readBookSource({ meibookUrl, language }, headers, source) {
  const base = endpoint(meibookUrl);
  if (source.bookReport) {
    const id = z.uuid().parse(source.bookReport);
    const res = await request(base + '/reports/' + id, { headers, accept: 'text/html', timeout: 20000 });
    const bytes = await readBody(res, 1_000_000);
    requireThat(
      /^text\/html(?:;|$)/i.test(res.headers.get('content-type')),
      'Invalid Meibook report',
      502,
    );
    return { name: 'report.html', bytes };
  }
  const mode = source.bookPage;
  requireThat(documentModes.has(mode), 'Invalid document collection');
  const query = new URLSearchParams({
    file: documentName.parse(source.label),
    page: String(pageNumber.parse(Number(source.location))),
    language: language === 'ja' ? 'ja' : 'vi',
    mode,
    session_id: mode,
    source_scope: 'topic',
  });
  const res = await request(base + '/sources/preview?' + query, {
    headers,
    accept: 'image/png, image/jpeg',
    timeout: 20000,
  });
  const bytes = await readBody(res, 10 * 1024 * 1024);
  const type = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (type === 'image/png' && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
    return { name: source.label + '.png', bytes };
  requireThat(
    type === 'image/jpeg' && bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])),
    'Invalid Meibook preview',
    502,
  );
  return { name: source.label + '.jpg', bytes };
}
