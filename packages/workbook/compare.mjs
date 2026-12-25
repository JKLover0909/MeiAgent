import { requireThat } from '../protocol/errors.mjs';
import { addAmount, findColumn, number, selectRows } from './analysis.mjs';

const unitName = /^(?:unit of measure|unit|uom|currency|đvt|đơn vị(?: tính)?|tiền tệ|単位|通貨)$/iu;
const keyText = (value) =>
  String(value ?? '')
    .normalize('NFC')
    .trim();

function precision(value) {
  requireThat(Number.isFinite(value), 'Result is outside the supported range');
  return Number(value.toPrecision(15));
}

function indexSheet(input) {
  const { path, sheet, key, column, unit, headerRow = 1 } = input;
  const { get, headers, indices } = selectRows(sheet, input);
  const id = findColumn(headers, key);
  const amount = findColumn(headers, column);
  requireThat(id !== amount, 'Choose a different column for the key and amount');
  const candidates = headers.flatMap((name, i) =>
    i !== id && i !== amount && unitName.test(keyText(name)) ? [i] : [],
  );
  requireThat(unit || candidates.length <= 1, 'Select the column that gives units for this amount');
  const unitIndex = unit ? findColumn(headers, unit) : candidates[0];
  const groups = new Map();
  const evidence = {
    path,
    sheet: sheet.name,
    key,
    column,
    unit: unitIndex == null ? undefined : headers[unitIndex],
    filters: input.filters ?? [],
    first: headerRow + 1,
    last: sheet.rows.length,
    matched: 0,
    used: 0,
    nonNumeric: 0,
    missingKeys: 0,
    duplicateKeys: 0,
  };
  for (const row of indices) {
    evidence.matched++;
    const label = keyText(get(id, row));
    if (!label) {
      evidence.missingKeys++;
      continue;
    }
    requireThat(label.length <= 512, 'A comparison key exceeds 512 characters');
    const group = groups.get(label) ?? {
      count: 0,
      lines: [],
      sum: 0,
      correction: 0,
      invalid: false,
      mixed: false,
    };
    if (group.count === 1) evidence.duplicateKeys++;
    group.count++;
    if (group.lines.length < 10) group.lines.push(row + 1);
    if (unitIndex != null) {
      const value = keyText(get(unitIndex, row));
      if (!value || (group.unit !== undefined && group.unit !== value)) group.mixed = true;
      group.unit ??= value;
    }
    const value = number(get(amount, row));
    if (value === null) {
      group.invalid = true;
      evidence.nonNumeric++;
    } else {
      addAmount(group, value);
      evidence.used++;
    }
    groups.set(label, group);
    requireThat(groups.size <= 10000, 'Too many comparison keys. Refine the filters.');
  }
  return { groups, evidence };
}

function side(group, aggregate) {
  if (!group) return { value: null, count: 0, lines: [] };
  const { count, lines, unit, mixed, invalid } = group;
  const duplicate = count > 1 && !aggregate;
  const value = invalid || mixed || duplicate ? null : precision(group.sum);
  return { value, count, lines, unit, mixed, invalid, duplicate };
}

function compareAmounts(left, right, tolerance) {
  if (left.duplicate || right.duplicate) return { status: 'duplicate' };
  if (left.invalid || right.invalid) return { status: 'invalid' };
  if (left.mixed || right.mixed) return { status: 'unit' };
  if (!left.count) return { status: 'actual_only' };
  if (!right.count) return { status: 'baseline_only' };
  if (left.unit !== right.unit) return { status: 'unit' };
  const difference = precision(right.value - left.value);
  const percent = left.value === 0 ? null : precision((difference / left.value) * 100);
  const rounding = Number.EPSILON * Math.max(Math.abs(left.value), Math.abs(right.value));
  const status = Math.abs(difference) <= tolerance + rounding ? 'same' : 'changed';
  return { status, difference, percent };
}

// Compare the union of keys. Missing, invalid and ambiguous inputs never become zero.
export function compareSheets(baseline, actual, { duplicates = 'flag', tolerance = 0 } = {}) {
  requireThat(
    ['flag', 'sum'].includes(duplicates) && Number.isFinite(tolerance) && tolerance >= 0,
    'Invalid comparison options',
  );
  const left = indexSheet(baseline);
  const right = indexSheet(actual);
  const keys = new Set([...left.groups.keys(), ...right.groups.keys()]);
  requireThat(keys.size <= 10000, 'Too many comparison keys. Refine the filters.');
  const counts = {
    same: 0,
    changed: 0,
    baseline_only: 0,
    actual_only: 0,
    duplicate: 0,
    invalid: 0,
    unit: 0,
  };
  const results = [];
  for (const group of keys) {
    const a = side(left.groups.get(group), duplicates === 'sum');
    const b = side(right.groups.get(group), duplicates === 'sum');
    const result = compareAmounts(a, b, tolerance);
    counts[result.status]++;
    results.push({ group, baseline: a, actual: b, ...result });
  }
  results.sort(
    (a, b) =>
      Number(a.status === 'same') - Number(b.status === 'same') ||
      Math.abs(b.difference ?? 0) - Math.abs(a.difference ?? 0),
  );
  return {
    operation: 'compare',
    groupBy: baseline.key,
    duplicates,
    tolerance,
    counts,
    evidence: [left.evidence, right.evidence],
    results,
  };
}

function lines(item) {
  return item.lines.join(', ') + (item.count > item.lines.length ? ', …' : '');
}

export function comparisonSheets(report) {
  const rows = [
    [
      'Key',
      'Status',
      'Baseline',
      'Actual',
      'Difference',
      'Change (%)',
      'Baseline unit',
      'Actual unit',
      'Baseline count',
      'Actual count',
      'Baseline rows',
      'Actual rows',
    ],
    ...report.results.map(({ group, status, baseline, actual, difference, percent }) => [
      group,
      status,
      baseline.value,
      actual.value,
      difference ?? null,
      percent ?? null,
      baseline.unit ?? '',
      actual.unit ?? '',
      baseline.count,
      actual.count,
      lines(baseline),
      lines(actual),
    ]),
  ];
  const evidence = [
    [
      'Source',
      'File',
      'Sheet',
      'Key',
      'Value',
      'Unit',
      'First row',
      'Last row',
      'Filtered rows',
      'Numeric rows',
      'Missing key',
      'Invalid amount',
      'Duplicate keys',
      'Filters',
    ],
    ...report.evidence.map((e, i) => [
      i === 0 ? 'Baseline' : 'Actual',
      e.path.split('/').at(-1),
      e.sheet,
      e.key,
      e.column,
      e.unit ?? '',
      e.first,
      e.last,
      e.matched,
      e.used,
      e.missingKeys,
      e.nonNumeric,
      e.duplicateKeys,
      JSON.stringify(e.filters),
    ]),
    [],
    ['Duplicates', report.duplicates],
    ['Absolute tolerance', report.tolerance],
    ['Difference', 'Actual minus baseline'],
    ['Change (%)', 'Difference divided by baseline, multiplied by 100. Blank for a zero baseline.'],
    ['References', 'Up to 10 source row numbers per key and side. Counts cover all matching rows.'],
  ];
  return [
    { name: 'Comparison', rows },
    { name: 'Sources', rows: evidence },
  ];
}
