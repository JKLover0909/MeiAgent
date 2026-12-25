import test from 'node:test';
import assert from 'node:assert/strict';
import { createWord, createSlides, readOffice, editOffice } from '../packages/documents/office.mjs';
import { officeParts } from '../packages/documents/archive.mjs';

test('Word edits span runs, retain tables and handle XML metacharacters', async () => {
  const bytes = await createWord({
    title: 'R&D',
    content: 'Hello **world** 42\nHello world Hello world',
    table: [
      ['Item', 'Count'],
      ['A', '1'],
    ],
  });
  const updated = editOffice(bytes, 'docx', [{ find: 'Hello world', replace: 'Xin chào <&>' }]);
  assert.equal(updated.count, 3);
  const units = readOffice(updated.bytes, 'docx');
  assert.equal(units[1].text, 'Xin chào <&> 42');
  assert.equal(units[2].text, 'Xin chào <&> Xin chào <&>');
  assert.ok(units.some((unit) => unit.text === 'Item'));
  assert.throws(() => editOffice(bytes, 'docx', [{ find: 'missing', replace: 'no' }]), /not found/);
});

test('slide edits are scoped and preserve speaker notes and charts', async () => {
  const bytes = await createSlides({
    slides: [
      { title: 'Hello world', points: ['A', 'B'], notes: 'Example' },
      { title: 'Hello world', chart: { labels: ['A', 'B'], values: [2, 8] } },
    ],
  });
  const updated = editOffice(bytes, 'pptx', [{ find: 'Hello world', replace: 'Xin chào', slide: 2 }]);
  assert.equal(updated.count, 1);
  const units = readOffice(updated.bytes, 'pptx');
  assert.match(units[0].text, /Hello world/);
  assert.match(units[0].notes, /Example/);
  assert.equal(units[1].text.split('\n')[0], 'Xin chào');
  const chart = 'ppt/charts/chart1.xml';
  assert.ok(officeParts(bytes)[chart]);
  assert.deepEqual(officeParts(bytes)[chart], officeParts(updated.bytes)[chart]);
});
