import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { AppError, requireThat } from '../protocol/errors.mjs';

export function officeParts(bytes, { editing = false, embedded = false } = {}) {
  const seen = new Set();
  let expanded = 0;
  let files;
  try {
    files = unzipSync(bytes, {
      filter({ name, originalSize }) {
        expanded += originalSize;
        requireThat(
          name &&
            !seen.has(name) &&
            seen.size < 5000 &&
            originalSize <= 32 * 1024 * 1024 &&
            expanded <= 96 * 1024 * 1024,
          'Document exceeds the extraction limit',
        );
        requireThat(
          !/(^\/|\\|(?:^|\/)(?:\.{1,2}|__proto__|constructor)(?:\/|$)|\0)/.test(name),
          'Invalid document entry',
        );
        seen.add(name);
        if (editing)
          requireThat(
            !/vbaProject|activeX\/|externalLinks\/|oleObject/i.test(name),
            'Active content is unsupported',
          );
        return true;
      },
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Unreadable Office document');
  }
  requireThat(files['[Content_Types].xml'], 'Missing Office content types');
  for (const [name, value] of Object.entries(files)) {
    if (editing && /embeddings\/.+/i.test(name)) {
      requireThat(
        !embedded && /^ppt\/embeddings\/[^/]+\.xlsx$/i.test(name),
        'Unsupported embedded object',
      );
      officeParts(value, { editing: true, embedded: true });
    }
    if (!/\.(xml|rels)$/i.test(name)) continue;
    const xml = strFromU8(value);
    requireThat(!/<!DOCTYPE|<!ENTITY/i.test(xml), 'Unsupported XML declaration');
    if (editing && name.endsWith('.rels')) {
      const rels = xmlDoc(value).getElementsByTagNameNS('*', 'Relationship');
      for (const link of Array.from(rels)) {
        requireThat(
          !/^external$/i.test(link.getAttribute('TargetMode') || '') &&
            !/^(?:[a-z]+:|\/{2}|\\)/i.test((link.getAttribute('Target') || '').trim()),
          'Remove external links before editing this document',
        );
      }
    }
    if (editing)
      requireThat(
        !/(?:DDEAUTO|INCLUDETEXT|INCLUDEPICTURE|WEBSERVICE\s*\(|<w:altChunk)/i.test(xml),
        'Unsupported dynamic content',
      );
  }
  return files;
}

export function xmlDoc(bytes) {
  try {
    const input = strFromU8(bytes);
    requireThat(!/<!DOCTYPE|<!ENTITY/i.test(input), 'Unsupported XML declaration');
    return new DOMParser({
      onError(level) {
        if (level !== 'warning') throw new Error('xml');
      },
    }).parseFromString(input, 'application/xml');
  } catch {
    throw new AppError('Invalid Office XML');
  }
}

export const xmlBytes = (doc) => strToU8(new XMLSerializer().serializeToString(doc));

export function packOffice(files) {
  const bytes = Buffer.from(zipSync(files, { level: 5 }));
  officeParts(bytes, { editing: true });
  return bytes;
}
