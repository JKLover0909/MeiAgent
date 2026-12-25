import { requireThat } from '../protocol/errors.mjs';

export function column(index) {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}
function columnIndex(name) {
  return [...name].reduce((value, char) => value * 26 + char.charCodeAt(0) - 64, 0) - 1;
}
export function number(input) {
  if (typeof input === 'number' && Number.isFinite(input)) return input;
  if (typeof input !== 'string' || !/^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?%?$/.test(input.trim()))
    return null;
  const value =
    Number(input.replaceAll(',', '').replace('%', '').trim()) / (input.trim().endsWith('%') ? 100 : 1);
  return Number.isFinite(value) ? value : null;
}

function reference(address) {
  const match = /^([A-Z]{1,3})([1-9]\d{0,5})$/.exec(address);
  requireThat(match, 'Invalid cell address');
  return [columnIndex(match[1]), Number(match[2]) - 1];
}

// Evaluate a constrained numeric grammar. Unrecognized formulas stay unresolved.
export function evaluateCells(sheet) {
  const cache = new Map(),
    active = new Set();
  let budget = 1000000;
  function cell(c, r) {
    const key = column(c) + (r + 1);
    const formula = sheet.formulas?.[key];
    if (!formula || sheet.rows[r]?.[c] != null) return sheet.rows[r]?.[c] ?? null;
    if (cache.has(key)) return cache.get(key);
    requireThat(!active.has(key) && active.size < 50 && --budget >= 0, 'Circular or too complex formula');
    active.add(key);
    try {
      const tokens =
        formula
          .toUpperCase()
          .replace(/[\s$]/g, '')
          .match(/\d+(?:\.\d+)?|[A-Z]+\d*|./g) ?? [];
      let i = 0;
      const take = (symbol) => tokens[i] === symbol && ++i > 0;
      function primary(depth) {
        requireThat(depth < 75 && --budget >= 0, 'Formula is too complex');
        if (take('(')) {
          const n = expression(0, depth + 1);
          requireThat(take(')'), 'Missing parenthesis');
          return n;
        }
        if (take('-')) return -primary(depth + 1);
        const token = tokens[i++] || '';
        if (/^\d/.test(token)) return Number(token);
        if (/^(SUM|COUNT|AVERAGE|MIN|MAX|ROUND|ABS)$/.test(token) && take('(')) {
          const numbers = [];
          do {
            if (tokens[i + 1] === ':') {
              const [left, top] = reference(tokens[i]);
              const [right, bottom] = reference(tokens[i + 2]);
              requireThat(
                left <= right && top <= bottom && (bottom - top + 1) * (right - left + 1) <= 500000,
                'Invalid range',
              );
              i += 3;
              for (let row = top; row <= bottom; row++)
                for (let col = left; col <= right; col++) {
                  requireThat(--budget >= 0, 'Calculation budget exceeded');
                  const n = number(cell(col, row));
                  if (n != null) numbers.push(n);
                }
            } else numbers.push(expression(0, depth + 1));
          } while (take(','));
          requireThat(take(')'), 'Invalid function arguments');
          if (token === 'COUNT') return numbers.length;
          if (token === 'SUM') return numbers.reduce((a, b) => a + b, 0);
          requireThat(numbers.length, 'No numeric inputs');
          if (token === 'AVERAGE') return numbers.reduce((a, b) => a + b, 0) / numbers.length;
          if (token === 'ABS') return Math.abs(numbers[0]);
          if (token === 'ROUND') {
            const factor = 10 ** (numbers[1] ?? 0);
            return Math.round(numbers[0] * factor) / factor;
          }
          return numbers.reduce((a, b) => (token === 'MIN' ? Math.min(a, b) : Math.max(a, b)));
        }
        const value = number(cell(...reference(token)));
        requireThat(value != null, 'Expected a numeric cell');
        return value;
      }
      function expression(prec, depth) {
        let value = primary(depth + 1);
        if (take('%')) value /= 100;
        const precedence = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 3 };
        while ((precedence[tokens[i]] ?? 0) > prec) {
          const op = tokens[i++];
          const rhs = expression(precedence[op], depth + 1);
          switch (op) {
            case '+':
              value += rhs;
              break;
            case '-':
              value -= rhs;
              break;
            case '*':
              value *= rhs;
              break;
            case '/':
              value /= rhs;
              break;
            case '^':
              value **= rhs;
              break;
          }
        }
        return value;
      }
      const value = expression(0, 0);
      requireThat(i === tokens.length && Number.isFinite(value), 'Unsupported formula or invalid result');
      cache.set(key, value);
      return value;
    } finally {
      active.delete(key);
    }
  }
  return cell;
}

export function previewSheet(sheet, offset = 0, limit = 40, maxColumns = 32) {
  const cell = evaluateCells(sheet);
  const width = Math.min(
    maxColumns,
    sheet.rows.reduce((max, row) => Math.max(max, row?.length ?? 0), 0),
  );
  const missing = [];
  const rows = Array.from({ length: Math.min(limit, Math.max(0, sheet.rows.length - offset)) }, (_, i) =>
    Array.from({ length: width }, (_, c) => {
      try {
        return cell(c, i + offset);
      } catch {
        const key = column(c) + (i + offset + 1);
        missing.push(key);
        return '=' + sheet.formulas[key];
      }
    }),
  );
  return { name: sheet.name, rows, offset, total: sheet.rows.length, unresolved: missing };
}

export function findColumn(headers, input) {
  const key = String(input).normalize('NFC').trim().toLowerCase();
  requireThat(key, 'Choose a column name or @A address');
  const explicit = /^@([a-z]{1,3})$/.exec(key);
  const matches = explicit
    ? []
    : headers.flatMap((h, index) =>
        String(h ?? '')
          .normalize('NFC')
          .trim()
          .toLowerCase() === key
          ? [index]
          : [],
      );
  requireThat(matches.length < 2, 'Duplicate column names. Use @A, @B or another column address.');
  const address = explicit?.[1] ?? key;
  const index = matches[0] ?? (/^[a-z]{1,3}$/.test(address) ? columnIndex(address.toUpperCase()) : -1);
  requireThat(index >= 0 && index < headers.length, 'Column not found: ' + input);
  return index;
}

const unitHeading =
  /^(?:unit of measure|unit|uom|currency|đvt|đơn vị(?: tính)?|tiền tệ|đơn vị tiền tệ|単位|通貨)$/iu;

export function findUnitColumn(headers, requested, excluded) {
  if (requested) {
    const index = findColumn(headers, requested);
    requireThat(!excluded.includes(index), 'Use a separate column for units');
    return index;
  }
  const candidates = headers.flatMap((name, index) =>
    !excluded.includes(index) &&
    unitHeading.test(
      String(name ?? '')
        .normalize('NFC')
        .trim(),
    )
      ? [index]
      : [],
  );
  requireThat(candidates.length <= 1, 'Select the column that gives units for this amount');
  return candidates[0];
}

export function selectRows(sheet, { headerRow = 1, filters = [] } = {}) {
  const get = evaluateCells(sheet);
  const headers = sheet.rows[headerRow - 1] || [];
  requireThat(headers.length > 0, 'Header row not found');
  const conditions = filters.map((f) => ({ ...f, index: findColumn(headers, f.column) }));
  function* indices() {
    for (let row = headerRow; row < sheet.rows.length; row++) {
      if (
        !sheet.formulaRows?.has(row) &&
        !sheet.rows[row]?.some((value) => value != null && value !== '')
      )
        continue;
      const accepted = conditions.every(({ index, op, value }) => {
        const tested = get(index, row);
        if (op === 'contains')
          return String(tested ?? '')
            .toLowerCase()
            .includes(String(value).toLowerCase());
        if (op === 'eq') return String(tested ?? '') === String(value);
        if (op === 'ne') return String(tested ?? '') !== String(value);
        const a = number(tested),
          b = number(value);
        if (a === null || b === null) return false;
        return { gt: a > b, ge: a >= b, lt: a < b, le: a <= b }[op] === true;
      });
      if (accepted) yield row;
    }
  }
  return { get, headers, indices: indices() };
}

export function addAmount(stat, value) {
  const delta = value - stat.correction;
  const next = stat.sum + delta;
  requireThat(Number.isFinite(next), 'Result is outside the supported range');
  stat.correction = next - stat.sum - delta;
  stat.sum = next;
}

export function calculate(
  sources,
  { operation = 'sum', column: field, groupBy, unit, filters = [], headerRow = 1 },
) {
  const groups = new Map(),
    evidence = [];
  const paths = new Set();
  const numericOnly = !['count', 'distinct'].includes(operation);
  let hasUnits;
  requireThat(
    ['sum', 'count', 'average', 'min', 'max', 'distinct'].includes(operation),
    'Unknown operation',
  );
  for (const { path, sheet } of sources) {
    const identity = path.normalize('NFC').toLowerCase();
    requireThat(!paths.has(identity), 'A file was selected more than once: ' + path);
    paths.add(identity);
    const { get, headers, indices } = selectRows(sheet, { headerRow, filters });
    const target = field ? findColumn(headers, field) : undefined;
    const grouping = groupBy ? findColumn(headers, groupBy) : undefined;
    requireThat(operation === 'count' || target !== undefined, 'Choose a value column');
    const unitIndex = numericOnly || unit ? findUnitColumn(headers, unit, [target]) : undefined;
    hasUnits ??= unitIndex !== undefined;
    requireThat(
      hasUnits === (unitIndex !== undefined),
      'Select a unit column present in every input file',
    );
    const source = {
      path,
      sheet: sheet.name,
      column: field,
      unit: unitIndex === undefined ? undefined : String(headers[unitIndex] || unit),
      first: headerRow + 1,
      last: sheet.rows.length,
      matched: 0,
      used: 0,
      nonNumeric: 0,
    };
    for (const row of indices) {
      source.matched++;
      const group = grouping === undefined ? 'Total' : String(get(grouping, row) ?? '');
      const value = target === undefined ? 1 : get(target, row);
      const numeric = number(value);
      if (value == null || value === '' || (numeric === null && numericOnly)) {
        source.nonNumeric++;
        continue;
      }
      let unitValue;
      if (unitIndex !== undefined) {
        unitValue = String(get(unitIndex, row) ?? '')
          .normalize('NFC')
          .trim();
        requireThat(unitValue, 'Missing unit in ' + path + ' at row ' + (row + 1));
      }
      const key = JSON.stringify([group, unitValue]);
      source.used++;
      const stat = groups.get(key) ?? {
        group,
        unit: unitIndex === grouping ? undefined : unitValue,
        count: 0,
        sum: 0,
        correction: 0,
        min: Infinity,
        max: -Infinity,
        unique: new Set(),
      };
      stat.count++;
      if (numericOnly) {
        addAmount(stat, numeric);
        stat.min = Math.min(stat.min, numeric);
        stat.max = Math.max(stat.max, numeric);
      }
      if (operation === 'distinct') stat.unique.add(value);
      groups.set(key, stat);
      requireThat(groups.size <= 10000, 'Too many groups. Refine your filters.');
    }
    evidence.push(source);
  }
  const results = Array.from(groups.values(), (stat) => {
    let value = stat[operation];
    if (operation === 'average') value = stat.sum / stat.count;
    if (operation === 'distinct') value = stat.unique.size;
    requireThat(Number.isFinite(value), 'Result is outside the supported range');
    const result = { group: stat.group, value: Number(value.toPrecision(15)), rows: stat.count };
    if (stat.unit) result.unit = stat.unit;
    return result;
  });
  return { operation, column: field, groupBy, filters, results, evidence };
}

export function calculationSheets(report) {
  const units = report.results.some((r) => r.unit);
  const rows = [
    [report.groupBy || 'Group', report.operation, 'Rows', ...(units ? ['Unit'] : [])],
    ...report.results.map((r) => [r.group, r.value, r.rows, ...(units ? [r.unit ?? ''] : [])]),
  ];
  const sources = [
    [
      'File',
      'Sheet',
      'Value',
      'Group',
      'Unit',
      'First row',
      'Last row',
      'Matched',
      'Used',
      'Excluded',
      'Filters',
    ],
    ...report.evidence.map((e) => [
      e.attachmentId ? e.path.split('/').at(-1) : e.path,
      e.sheet,
      report.column ?? '',
      report.groupBy ?? '',
      e.unit ?? '',
      e.first,
      e.last,
      e.matched,
      e.used,
      e.nonNumeric,
      JSON.stringify(report.filters),
    ]),
  ];
  return [
    { name: 'Results', rows },
    { name: 'Sources', rows: sources },
  ];
}
