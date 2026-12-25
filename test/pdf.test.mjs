import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPdf } from '../packages/documents/pdf.mjs';

import { pdfFixture } from './helpers/pdf.mjs';

test('PDF extraction keeps page numbers and renders pages without text for vision', async () => {
  const doc = await readPdf(pdfFixture(), { scans: true });
  assert.equal(doc.total, 2);
  assert.equal(doc.units[0].text, 'MeiAgent report');
  assert.equal(doc.units[1].label, 'p. 2');
  assert.match(doc.units[1].image, /^data:image\/jpeg;base64,/);
  await assert.rejects(readPdf(pdfFixture(), { start: 3 }), /Invalid page/);
});
