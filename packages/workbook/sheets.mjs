import { officeParts, packOffice, xmlDoc, xmlBytes } from '../documents/archive.mjs';
import { requireThat } from '../protocol/errors.mjs';
import {
  MAX_CELLS,
  MAX_ROWS,
  MAX_COLUMNS,
  ns,
  checkedValue,
  elements,
  colNum,
  workbookParts,
} from './format.mjs';
export { readWorkbook } from './read.mjs';
export { createWorkbook } from './create.mjs';

function validateSheets(files) {
  let cells = 0;
  for (const [path, bytes] of Object.entries(files)) {
    if (!/^xl\/worksheets\/[^/]+\.xml$/.test(path)) continue;
    const xml = Buffer.from(bytes).toString('utf8');
    for (const match of xml.matchAll(/<c\b[^>]*\br="([A-Z]+)(\d+)"/g)) {
      const col = [...match[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
      requireThat(
        ++cells <= MAX_CELLS && col <= MAX_COLUMNS && Number(match[2]) <= MAX_ROWS,
        'Spreadsheet exceeds the supported range',
      );
    }
  }
}

function assignCell(doc, cell, value) {
  while (cell.firstChild) cell.removeChild(cell.firstChild);
  cell.removeAttribute('t');
  if (value === null) return;
  const add = (parent, tag, text) => {
    const node = doc.createElementNS(ns, tag);
    if (text != null) node.textContent = String(text);
    parent.appendChild(node);
    return node;
  };
  if (typeof value === 'string') {
    cell.setAttribute('t', 'inlineStr');
    const text = add(add(cell, 'is'), 't', value);
    text.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
  } else if (typeof value === 'boolean') {
    cell.setAttribute('t', 'b');
    add(cell, 'v', Number(value));
  } else if (typeof value === 'object') add(cell, 'f', value.formula);
  else add(cell, 'v', value);
}

// Patch just the addressed XML cells. Excel recalculates formulas on the next open.
export function editWorkbook(bytes, { sheet, changes }) {
  const parts = officeParts(bytes, { editing: true });
  validateSheets(parts);
  const { tabs } = workbookParts(parts);
  const part = (sheet ? tabs.find((tab) => tab.name === sheet) : tabs[0])?.path;
  requireThat(part, 'Sheet not found');
  const doc = xmlDoc(parts[part]);
  const data = elements(doc, 'sheetData')[0];
  requireThat(data && changes?.length && changes.length <= 5000, 'Specify up to 5000 cell edits');
  const rows = new Map(elements(data, 'row').map((r) => [Number(r.getAttribute('r')), r]));
  for (const { address, value } of changes) {
    const key = address.toUpperCase();
    requireThat(/^[A-Z]{1,3}[1-9][0-9]{0,5}$/.test(key), 'Use an A1 cell reference');
    const rowNo = Number(key.replace(/[A-Z]/g, '')),
      col = colNum(key);
    requireThat(rowNo <= MAX_ROWS && col <= MAX_COLUMNS, 'Cell outside supported range');
    let row = rows.get(rowNo);
    if (!row) {
      row = doc.createElementNS(ns, 'row');
      row.setAttribute('r', String(rowNo));
      const next = elements(data, 'row').find((el) => Number(el.getAttribute('r')) > rowNo);
      data.insertBefore(row, next || null);
      rows.set(rowNo, row);
    }
    const cells = elements(row, 'c');
    let cell = cells.find((el) => el.getAttribute('r') === key);
    if (!cell) {
      cell = doc.createElementNS(ns, 'c');
      cell.setAttribute('r', key);
      const next = cells.find((el) => colNum(el.getAttribute('r')) > col);
      row.insertBefore(cell, next || null);
    }
    assignCell(doc, cell, checkedValue(value));
  }
  const dimensions = elements(doc, 'dimension')[0];
  if (dimensions) dimensions.parentNode.removeChild(dimensions);
  parts[part] = xmlBytes(doc);
  for (const key of Object.keys(parts).filter((name) => /^xl\/worksheets\/[^/]+\.xml$/.test(name))) {
    const tab = xmlDoc(parts[key]);
    const formulas = elements(tab, 'f');
    for (const formula of formulas) {
      const cell = formula.parentNode;
      const cached = elements(cell, 'v')[0];
      if (cached) cell.removeChild(cached);
    }
    if (formulas.length) parts[key] = xmlBytes(tab);
  }
  const workbook = xmlDoc(parts['xl/workbook.xml']);
  let calc = elements(workbook, 'calcPr')[0];
  if (!calc) calc = workbook.documentElement.appendChild(workbook.createElementNS(ns, 'calcPr'));
  calc.setAttribute('fullCalcOnLoad', '1');
  calc.setAttribute('forceFullCalc', '1');
  parts['xl/workbook.xml'] = xmlBytes(workbook);
  return packOffice(parts);
}
