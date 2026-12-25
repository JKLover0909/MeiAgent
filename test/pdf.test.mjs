import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPdf } from '../packages/documents/pdf.mjs';

function pdfFixture() {
  const stream = 'BT /F1 19 Tf 20 150 Td (MeiAgent report) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
  ];
  let file = '%PDF-1.4\n',
    xref = 'xref\n0 7\n0000000000 65535 f \n';
  for (const [i, object] of objects.entries()) {
    xref += String(file.length).padStart(10, '0') + ' 00000 n \n';
    file += i + 1 + ' 0 obj\n' + object + '\nendobj\n';
  }
  return Buffer.from(
    file + xref + 'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n' + file.length + '\n%%EOF',
  );
}
test('PDF extraction keeps page numbers and renders pages without text for vision', async () => {
  const doc = await readPdf(pdfFixture(), { scans: true });
  assert.equal(doc.total, 2);
  assert.equal(doc.units[0].text, 'MeiAgent report');
  assert.equal(doc.units[1].label, 'p. 2');
  assert.match(doc.units[1].image, /^data:image\/jpeg;base64,/);
  await assert.rejects(readPdf(pdfFixture(), { start: 3 }), /Invalid page/);
});
