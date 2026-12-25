import { extension, fingerprint } from '../workspace/files.mjs';
import { requireThat, AppError } from '../protocol/errors.mjs';
import { readOffice, unitText } from './office-content.mjs';
import { readPdf } from './pdf.mjs';
import { readWorkbook } from '../workbook/sheets.mjs';
import { previewSheet } from '../workbook/analysis.mjs';

const imageTypes = {
  '.png': 'image/png',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};
const tableTypes = ['.xlsx', '.csv', '.tsv'];
export function plainText(bytes) {
  try {
    const value = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    requireThat(!value.includes('\0'), 'Unsupported binary document');
    return value;
  } catch {
    throw new AppError('Use a supported document or UTF-8 text file');
  }
}
export async function preview(
  path,
  bytes,
  { start = 1, limit = 80, render = false, scans = false, signal, sheet } = {},
) {
  const ext = extension(path);
  const base = { path, size: bytes.length, sha256: fingerprint(bytes) };
  if (imageTypes[ext]) {
    requireThat(bytes.length <= 10 * 1024 * 1024, 'Image exceeds 10 MiB');
    return {
      ...base,
      kind: 'image',
      total: 1,
      units: [
        {
          label: path,
          text: '',
          image: 'data:' + imageTypes[ext] + ';base64,' + bytes.toString('base64'),
        },
      ],
    };
  }
  if (ext === '.pdf')
    return { ...base, ...(await readPdf(bytes, { start, limit, render, scans, signal })) };
  if (ext === '.docx' || ext === '.pptx') {
    const units = readOffice(bytes, ext.slice(1), { start, limit, render, combineRows: true });
    return {
      ...base,
      kind: ext.slice(1),
      total: units.length,
      units: units.slice(start - 1, start - 1 + limit),
    };
  }
  if (tableTypes.includes(ext)) {
    const sheets = await readWorkbook(bytes, ext.slice(1));
    const selected = sheet ? sheets.find((item) => item.name === sheet) : sheets[0];
    requireThat(selected, 'Worksheet not found');
    const table = previewSheet(selected, start - 1, limit);
    return {
      ...base,
      kind: 'table',
      total: table.total,
      table,
      sheets: sheets.map((item) => item.name),
      units: table.rows.map((row, i) => ({
        label: table.name + '!' + (start + i),
        text: row.join('\t'),
      })),
    };
  }
  const text = plainText(bytes);
  const lines = text.split(/\r?\n/);
  const units = lines
    .slice(start - 1, start - 1 + limit)
    .map((line, i) => ({ label: 'L' + (start + i), text: line.slice(0, 6000) }));
  const kind = path.endsWith('.scene.json')
    ? 'scene'
    : ext === '.html'
      ? 'html'
      : ext === '.svg'
        ? 'svg'
        : 'text';
  return {
    ...base,
    kind,
    total: lines.length,
    units,
    source: text.length <= 1_000_000 ? text : undefined,
  };
}

const normalize = (value) =>
  value.toLocaleLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
export async function searchDocuments(
  space,
  query,
  { paths, signal, limit = 25, resolveAttachment } = {},
) {
  const keywords = normalize(query).split(/\s+/).filter(Boolean).slice(0, 12);
  requireThat(keywords.length > 0, 'Enter a search term');
  const matches = [],
    skipped = [];
  const files = paths?.length ? paths : space.walk(1500).map((item) => item.path);
  let visited = 0,
    bytesRead = 0;
  for (const path of files) {
    signal?.throwIfAborted();
    if (visited >= 200 || bytesRead > 64 * 1024 * 1024) break;
    visited++;
    try {
      if (imageTypes[extension(path)]) continue;
      const raw = resolveAttachment?.(path) ?? space.read(path, 12 * 1024 * 1024);
      bytesRead += raw.length;
      let units;
      const ext = extension(path);
      if (tableTypes.includes(ext)) {
        const sheets = await readWorkbook(raw, ext.slice(1));
        units = sheets.flatMap((sheet) =>
          sheet.rows.flatMap((row, i) => [{ label: sheet.name + '!' + (i + 1), text: row.join('\t') }]),
        );
      } else if (ext === '.docx' || ext === '.pptx') {
        units = readOffice(raw, ext.slice(1), { combineRows: true });
      } else if (ext === '.pdf') {
        units = (await readPdf(raw, { limit: 200, signal })).units;
      } else {
        units = plainText(raw)
          .split(/\r?\n/)
          .map((text, i) => ({ label: 'L' + (i + 1), text }));
      }
      for (const unit of units) {
        const content = unitText(unit);
        const text = normalize(content);
        if (!keywords.every((word) => text.includes(word))) continue;
        const index = text.indexOf(keywords[0]);
        const score = (text.includes(normalize(query)) ? 2 : 1) + keywords.length / (1 + text.length);
        matches.push({
          path,
          label: unit.label,
          text: content.slice(Math.max(0, index - 90), index + 220),
          score,
        });
        if (matches.length > limit * 3) matches.sort((a, b) => b.score - a.score).splice(limit);
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      skipped.push(path);
    }
  }
  return {
    matches: matches
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ path, label, text }) => ({ path, label, text })),
    visited,
    skipped: skipped.length,
    truncated: visited < files.length,
  };
}
