import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSheets, comparisonSheets } from '../packages/workbook/compare.mjs';
import { createWorkbook, readWorkbook } from '../packages/workbook/sheets.mjs';

function input(rows, options = {}) {
  return {
    sheet: { name: 'Data', rows: [['Code', 'Amount', 'Unit'], ...rows] },
    key: 'Code',
    column: 'Amount',
    path: 'values.xlsx',
    ...options,
  };
}

test('comparison keeps leading zeros, missing rows, duplicate keys, bad amounts and mixed units distinct', async () => {
  const left = input([
    ['A', 100, 'g'],
    ['B', 0, 'm'],
    ['C', 10, 'g'],
    ['D', 1, 'm'],
    ['E', 4, 'm'],
    ['F', 10, 'g'],
    ['01', 1, 'm'],
    ['', 2, 'm'],
  ]);
  const right = input([
    ['A', 112, 'g'],
    ['B', 15, 'm'],
    ['C', 10, 'kg'],
    ['D', '?', 'm'],
    ['E', 3, 'm'],
    ['E', 1, 'm'],
    ['F', 10, 'g'],
    ['1', 1, 'm'],
  ]);
  const report = compareSheets(left, right);
  assert.deepEqual(report.counts, {
    changed: 2,
    same: 1,
    unit: 1,
    invalid: 1,
    duplicate: 1,
    baseline_only: 1,
    actual_only: 1,
  });
  const byKey = new Map(report.results.map((row) => [row.group, row]));
  assert.equal(byKey.get('A').percent, 12);
  assert.equal(byKey.get('B').percent, null);
  assert.equal(byKey.get('B').difference, 15);
  for (const key of ['C', 'D', 'E', '1', '01']) assert.equal(byKey.get(key).difference, undefined);
  assert.deepEqual(byKey.get('E').actual.lines, [6, 7]);
  assert.equal(report.evidence[0].missingKeys, 1);
  assert.equal(report.evidence[1].nonNumeric, 1);
  assert.equal(report.evidence[1].duplicateKeys, 1);
  const sums = compareSheets(left, right, { duplicates: 'sum' });
  assert.equal(sums.results.find((r) => r.group === 'E').difference, 0);
  assert.equal(sums.counts.same, 2);
  const exported = await readWorkbook(await createWorkbook({ sheets: comparisonSheets(report) }));
  assert.equal(exported[0].rows.length, 9);
  assert.equal(exported[1].rows[1][1], 'values.xlsx');
  assert.equal(exported[0].rows.find((row) => row[0] === 'E')[11], '6, 7');
});

test('comparisons use the entire filtered sheet, explicit column letters and bounded source references', () => {
  const left = input(Array.from({ length: 1000 }, () => ['A', 0.1, 'm']));
  const right = input([
    ['A', 100.01, 'm'],
    ['A', 2, 'kg'],
  ]);
  right.sheet.rows[0][2] = 'Amount';
  assert.throws(() => compareSheets(left, right), /Duplicate column/);
  right.column = '@B';
  right.unit = '@C';
  const result = compareSheets(left, right, { duplicates: 'sum' });
  assert.equal(result.results[0].status, 'unit');
  right.filters = [{ column: '@C', op: 'eq', value: 'm' }];
  const filtered = compareSheets(left, right, { duplicates: 'sum', tolerance: 0.01 });
  assert.equal(filtered.counts.same, 1);
  assert.equal(filtered.results[0].baseline.value, 100);
  assert.equal(filtered.results[0].baseline.count, 1000);
  assert.equal(filtered.results[0].baseline.lines.length, 10);
  assert.equal(filtered.evidence[1].matched, 1);
});
