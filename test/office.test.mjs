import test from 'node:test';
import assert from 'node:assert/strict';
import { createWord, createSlides, readOffice, editOffice } from '../packages/documents/office.mjs';
import { officeParts, packOffice, xmlDoc, xmlBytes } from '../packages/documents/archive.mjs';
import { preview, searchDocuments } from '../packages/documents/read.mjs';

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

test('Office preview keeps table rows and embedded charts aligned with the search result', async () => {
  const bytes = await createWord({
    content: '# Budget\n\n- Check orders',
    table: [
      ['Product', 'Items'],
      ['Gears', '24'],
    ],
    chart: { label: 'Trend', labels: ['April', 'May'], values: [-4, 8] },
  });
  const path = 'report.docx';
  const view = await preview(path, bytes, { render: true });
  assert.equal(view.units[0].style, 'heading1');
  assert.equal(view.units[1].style, 'list');
  assert.equal(view.units[2].heading, true);
  assert.deepEqual(view.units[3].row, ['Gears', '24']);
  assert.equal(view.units[3].heading, false);
  assert.match(view.units[4].pictures[0], /^data:image\/png/);
  assert.deepEqual(
    (await preview(path, bytes, { start: 2, limit: 2, render: true })).units,
    view.units.slice(1, 3),
  );
  assert.equal((await preview(path, bytes)).units[4].pictures, undefined);
  const space = { read: () => bytes };
  const hits = await searchDocuments(space, 'Gears 24', { paths: [path] });
  assert.equal(hits.matches[0].label, '¶4');
  assert.equal((await preview(path, bytes, { start: 4 })).units[0].text, 'Gears\t24');
  assert.equal((await searchDocuments(space, 'April', { paths: [path] })).matches[0].label, '¶5');
});

test('Reordered slides resolve titles, charts, edits and notes using presentation relationships', async () => {
  const original = await createSlides({
    slides: [
      { title: 'Plan', notes: 'Keep this slide' },
      {
        title: 'Plan',
        notes: 'Review adjustments',
        chart: { label: 'Costs', labels: ['A', 'B'], values: [3, -7] },
      },
    ],
  });
  const parts = officeParts(original);
  const document = xmlDoc(parts['ppt/presentation.xml']);
  const order = document.getElementsByTagNameNS('*', 'sldIdLst')[0];
  const ids = Array.from(order.getElementsByTagNameNS('*', 'sldId'));
  order.insertBefore(ids[1], ids[0]);
  parts['ppt/presentation.xml'] = xmlBytes(document);
  const deck = packOffice(parts);
  const revised = editOffice(deck, 'pptx', [{ slide: 1, find: 'Plan', replace: 'Actual' }]);
  const slides = readOffice(revised.bytes, 'pptx');
  assert.equal(slides[0].label, 'Slide 1');
  assert.equal(slides[0].notes, 'Review adjustments');
  assert.match(slides[0].text, /^Actual/);
  assert.deepEqual(slides[0].charts[0].rows, [
    ['A', 3],
    ['B', -7],
  ]);
  assert.equal(slides[1].notes, 'Keep this slide');
  assert.match(slides[1].text, /^Plan/);
  const space = { read: () => revised.bytes };
  for (const query of ['adjustments', 'Costs']) {
    const search = await searchDocuments(space, query, { paths: ['report.pptx'] });
    assert.equal(search.matches[0].label, 'Slide 1');
  }
});
