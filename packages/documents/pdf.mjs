import { AppError, requireThat } from '../protocol/errors.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, sep } from 'node:path';

export async function readPdf(
  bytes,
  { start = 1, limit = 25, render = false, scans = false, signal } = {},
) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // PDF.js requires a trailing forward slash and the Node loader reads native paths.
  const root = dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json'))).replaceAll(
    sep,
    '/',
  );
  const loading = getDocument({
    data: new Uint8Array(bytes),
    standardFontDataUrl: root + '/standard_fonts/',
    cMapUrl: root + '/cmaps/',
    cMapPacked: true,
    wasmUrl: root + '/wasm/',
    iccUrl: root + '/iccs/',
    useSystemFonts: false,
    enableXfa: false,
    isEvalSupported: false,
    maxImageSize: 16_000_000,
    verbosity: 0,
  });
  try {
    const pdf = await loading.promise;
    requireThat(Number.isInteger(start) && start > 0 && start <= pdf.numPages, 'Invalid page number');
    const last = Math.min(pdf.numPages, start + Math.min(limit, 200) - 1);
    const units = [];
    let rendered = 0;
    for (let pageNumber = start; pageNumber <= last; pageNumber++) {
      signal?.throwIfAborted();
      const page = await pdf.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        const text = content.items
          .map((t) => (t.str ?? '') + (t.hasEOL ? '\n' : ''))
          .join('')
          .trim();
        const unit = {
          label: 'p. ' + pageNumber,
          page: pageNumber,
          text: text.slice(0, 30000),
          scanned: text.length < 15,
        };
        if ((render || (scans && unit.scanned)) && rendered < 4) {
          const { createCanvas } = await import('@napi-rs/canvas');
          const size = page.getViewport({ scale: 1 });
          const scale = Math.min(2, 1500 / Math.max(size.width, size.height));
          const viewport = page.getViewport({ scale });
          const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
          await page.render({ canvasContext: canvas.getContext('2d'), viewport, background: 'white' })
            .promise;
          unit.image = canvas.toDataURL('image/jpeg', 0.87);
          rendered++;
        }
        units.push(unit);
      } finally {
        page.cleanup();
      }
    }
    return { kind: 'pdf', units, total: pdf.numPages };
  } catch (error) {
    if (signal?.aborted || error instanceof AppError) throw error;
    throw new AppError('Cannot read this PDF. Check its format and password.');
  } finally {
    await loading.destroy();
  }
}
