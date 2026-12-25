import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkbook, editWorkbook, readWorkbook } from '../packages/workbook/sheets.mjs';
import { calculate, calculationSheets, previewSheet } from '../packages/workbook/analysis.mjs';
import { searchDocuments } from '../packages/documents/read.mjs';
import { fixture } from './helpers/fixture.mjs';

test('cell edits preserve unrelated sheets and re-evaluate arithmetic without Excel', async () => {
  const initial = await createWorkbook({
    sheets: [
      {
        name: 'Budget',
        rows: [
          ['Department', 'Units', 'Amount'],
          ['Lab', 2, { formula: 'B2*2.5' }],
          ['Team', 3, 7],
        ],
      },
      { name: 'Notes', rows: [['Label'], ['giữ nguyên']] },
    ],
  });
  const bytes = editWorkbook(initial, {
    sheet: 'Budget',
    changes: [
      { address: 'B2', value: 4 },
      { address: 'A4', value: 'Total' },
      { address: 'C4', value: { formula: 'SUM(C2:C3)' } },
    ],
  });
  const sheets = await readWorkbook(bytes);
  assert.equal(sheets[1].rows[1][0], 'giữ nguyên');
  assert.equal(previewSheet(sheets[0]).rows[3][2], 17);
  assert.throws(() =>
    editWorkbook(bytes, { changes: [{ address: 'B2', value: { formula: 'WEBSERVICE("bad")' } }] }),
  );
});

test('aggregation spans files, reports exclusions and respects filters', async () => {
  const input = Buffer.from('Unit,Cost,Passed\nA,3,true\nB,4,true\nA,7,false\nB,?,true\n');
  const [sheet] = await readWorkbook(input, 'csv');
  const result = calculate(
    [
      { path: '1.csv', sheet },
      { path: '2.csv', sheet },
    ],
    {
      operation: 'sum',
      column: 'Cost',
      groupBy: 'Unit',
      filters: [{ column: 'Passed', op: 'eq', value: 'true' }],
    },
  );
  assert.deepEqual(result.results, [
    { group: 'A', value: 6, rows: 2 },
    { group: 'B', value: 8, rows: 2 },
  ]);
  assert.equal(result.evidence[0].nonNumeric, 1);
  assert.equal(result.evidence[0].matched, 3);
  const cycle = { name: 'Loop', rows: [['Data'], [null, 'row']], formulas: { A2: 'A2+1' } };
  assert.throws(() => calculate([{ path: 'x', sheet: cycle }], { column: 'A' }), /Circular/);
});

test('totals separate units across files, stop on ambiguous inputs and keep the evidence', async () => {
  const table = (path, rows) => ({ path, sheet: { name: 'Data', rows } });
  const first = table('jan.xlsx', [
    ['Team', 'Cost', 'Tiền tệ'],
    ['A', 5, 'USD'],
    ['A', 1, 'VND'],
  ]);
  const second = table('feb.csv', [
    ['Team', 'Cost', 'Currency'],
    ['A', 3, 'USD '],
    ['A', '?', 'VND'],
  ]);
  const options = { column: 'Cost', groupBy: 'Team' };
  const report = calculate([first, second], options);
  assert.deepEqual(report.results, [
    { group: 'A', value: 8, rows: 2, unit: 'USD' },
    { group: 'A', value: 1, rows: 1, unit: 'VND' },
  ]);
  const [result, sources] = await readWorkbook(
    await createWorkbook({ sheets: calculationSheets(report) }),
  );
  assert.deepEqual(result.rows[1], ['A', 8, 2, 'USD']);
  assert.deepEqual(sources.rows[2].slice(0, 10), [
    'feb.csv',
    'Data',
    'Cost',
    'Team',
    'Currency',
    2,
    3,
    2,
    1,
    1,
  ]);
  const ambiguous = table('mixed.csv', [
    ['Currency', 'Unit', 'Cost'],
    ['USD', 'kg', 3],
  ]);
  assert.throws(() => calculate([first, first], options), /more than once/);
  assert.throws(
    () =>
      calculate(
        [
          first,
          table('no.csv', [
            ['Team', 'Cost'],
            ['A', 2],
          ]),
        ],
        options,
      ),
    /every input/,
  );
  assert.throws(() => calculate([ambiguous], { column: 'Cost' }), /Select the column/);
  assert.throws(
    () =>
      calculate(
        [
          table('blank.csv', [
            ['Currency', 'Cost'],
            ['', 9],
          ]),
        ],
        { column: 'Cost' },
      ),
    /Missing unit/,
  );
  assert.equal(calculate([ambiguous], { column: 'Cost', unit: 'Currency' }).results[0].unit, 'USD');
});

test('search normalizes accents and keeps exact file and row references', async (t) => {
  const { space } = fixture(t);
  space.write('terms.txt', 'line 1\nĐơn giá mới');
  space.write('table.csv', 'label,cost\nĐơn giá,10\n');
  const { matches } = await searchDocuments(space, 'don gia');
  assert.deepEqual(matches.map((m) => m.label).sort(), ['Data!2', 'L2']);
});
