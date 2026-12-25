import { SaxesParser } from 'saxes';
import { parse } from 'csv-parse/sync';
import { officeParts, xmlDoc } from '../documents/archive.mjs';
import { requireThat, AppError } from '../protocol/errors.mjs';
import { column } from './analysis.mjs';
import { workbookParts, MAX_CELLS, MAX_ROWS, MAX_COLUMNS, colNum, elements } from './format.mjs';

function scan(bytes, { open, close, text }) {
  const parser = new SaxesParser();
  const local = (name) => name.slice(name.indexOf(':') + 1);
  parser.on('opentag', (tag) => open(local(tag.name), tag.attributes));
  parser.on('closetag', (tag) => close(local(tag.name)));
  parser.on('text', text);
  parser.on('cdata', text);
  try {
    parser.write(new TextDecoder('utf-8', { fatal: true }).decode(bytes)).close();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Invalid workbook XML');
  }
}

function sharedStrings(bytes) {
  if (!bytes) return [];
  const strings = [];
  let item = '',
    reading = false,
    pronunciation = false;
  scan(bytes, {
    open(name) {
      if (name === 'si') item = '';
      if (name === 'rPh') pronunciation = true;
      if (name === 't' && !pronunciation) reading = true;
    },
    text(value) {
      if (reading) item += value;
    },
    close(name) {
      if (name === 'rPh') pronunciation = false;
      if (name === 't') reading = false;
      if (name === 'si') {
        requireThat(strings.length < MAX_CELLS && item.length <= 32767, 'Shared string limit exceeded');
        strings.push(item);
      }
    },
  });
  return strings;
}

function calendarStyles(bytes) {
  if (!bytes) return [];
  const doc = xmlDoc(bytes);
  const formats = new Set([
    14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 47, 50, 51, 52, 53,
    54, 55, 56, 57, 58,
  ]);
  for (const format of elements(doc, 'numFmt')) {
    const code = (format.getAttribute('formatCode') || '').replace(/"[^"]*"|\[[^\]]+\]|\\./g, '');
    if (/[yd]|h+:m|m+:s/i.test(code)) formats.add(Number(format.getAttribute('numFmtId')));
  }
  const styles = elements(doc, 'cellXfs')[0];
  return styles
    ? elements(styles, 'xf').map((style) => formats.has(Number(style.getAttribute('numFmtId'))))
    : [];
}

function scalar(cell, context) {
  const { type, style, value } = cell;
  if (type === 'inlineStr' || type === 'str' || type === 'd' || type === 'e') return value;
  if (!value.trim()) return null;
  if (type === 's') {
    const text = context.strings[Number(value)];
    requireThat(typeof text === 'string', 'Invalid shared string reference');
    return text;
  }
  if (type === 'b') return value === '1' || value === 'true';
  const n = Number(value);
  requireThat(Number.isFinite(n), 'Invalid number in worksheet');
  if (!context.dateStyles[style]) return n;
  // Excel's 1900 calendar reserves serial number 60 for the fictitious 29 February.
  if (!context.epoch1904 && Math.floor(n) === 60) return '1900-02-29';
  const offset = context.epoch1904 ? 24107 : n < 60 ? 25568 : 25569;
  const date = new Date(Math.round((n - offset) * 86400_000));
  requireThat(Number.isFinite(date.getTime()), 'Date outside supported range');
  return date.toISOString();
}

function readSheet(bytes, name, context) {
  const rows = [],
    formulas = {},
    formulaRows = new Set();
  let row = 0,
    col = 0,
    field = '',
    data = false,
    phonetic = false,
    cell;
  scan(bytes, {
    open(tag, attrs) {
      if (tag === 'sheetData') data = true;
      if (!data) return;
      if (tag === 'row') {
        row = attrs.r ? Number(attrs.r) : row + 1;
        requireThat(Number.isInteger(row) && row > 0 && row <= MAX_ROWS, 'Worksheet row limit exceeded');
        col = 0;
      }
      if (tag === 'c') {
        const address = attrs.r || column(col) + row;
        const match = /^([A-Z]{1,3})([1-9]\d{0,5})$/.exec(address);
        requireThat(match && Number(match[2]) === row && row > 0, 'Invalid cell reference');
        col = colNum(address);
        requireThat(
          col <= MAX_COLUMNS && ++context.cells <= MAX_CELLS,
          'Spreadsheet exceeds the supported range',
        );
        cell = {
          address,
          type: attrs.t,
          style: Number(attrs.s),
          value: '',
          formula: '',
          computed: false,
        };
      }
      if (!cell) return;
      if (tag === 'rPh') phonetic = true;
      if (tag === 'v' || (tag === 't' && !phonetic && cell.type === 'inlineStr')) field = 'value';
      if (tag === 'f') {
        field = 'formula';
        cell.computed = true;
      }
    },
    text(value) {
      if (field && cell) cell[field] += value;
    },
    close(tag) {
      if (tag === 'sheetData') data = false;
      if (tag === 'rPh') phonetic = false;
      if (['t', 'v', 'f'].includes(tag)) field = '';
      if (tag !== 'c' || !cell) return;
      const value = scalar(cell, context);
      rows[row - 1] ??= [];
      rows[row - 1][col - 1] = value;
      if (cell.computed) {
        formulas[cell.address] = cell.formula || '#SHARED!';
        formulaRows.add(row - 1);
      }
      cell = undefined;
    },
  });
  return { name, rows, formulas, formulaRows };
}

export async function readWorkbook(bytes, type = 'xlsx') {
  return parseWorkbook(bytes, type);
}

export function parseWorkbook(bytes, type = 'xlsx') {
  if (type === 'csv' || type === 'tsv') {
    let cells = 0,
      rows;
    try {
      rows = parse(bytes, {
        bom: true,
        skip_empty_lines: true,
        relax_column_count: true,
        delimiter: type === 'tsv' ? '\t' : ',',
        max_record_size: 500_000,
        on_record(row, info) {
          cells += row.length;
          requireThat(
            info.records <= MAX_ROWS && row.length <= MAX_COLUMNS && cells <= MAX_CELLS,
            'Table is too large',
          );
          return row;
        },
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError('Invalid delimited text');
    }
    return [{ name: 'Data', rows, formulas: {} }];
  }
  const parts = officeParts(bytes);
  const { tabs, epoch1904 } = workbookParts(parts);
  const context = {
    cells: 0,
    epoch1904,
    strings: sharedStrings(parts['xl/sharedStrings.xml']),
    dateStyles: calendarStyles(parts['xl/styles.xml']),
  };
  return tabs.map((tab) => readSheet(parts[tab.path], tab.name, context));
}
