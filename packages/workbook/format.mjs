import { posix } from 'node:path';
import { requireThat } from '../protocol/errors.mjs';
import { xmlDoc } from '../documents/archive.mjs';

export const MAX_CELLS = 500_000;
export const MAX_ROWS = 100_000;
export const MAX_COLUMNS = 512;
export const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
export const relations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const elements = (element, name) => Array.from(element.getElementsByTagNameNS(ns, name));
export const colNum = (address) =>
  [...address.replace(/\d+$/, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);

export function checkedValue(value) {
  if (value !== null && typeof value === 'object') {
    const formula = String(value.formula || '')
      .trim()
      .replace(/^=/, '');
    requireThat(
      formula.length <= 1000 &&
        /^[\w$ .()+\-*/:,^%]+$/i.test(formula) &&
        !/\b(?:WEBSERVICE|HYPERLINK|RTD|INDIRECT|DDE|CALL|EXEC|REGISTER|IMAGE|FILTERXML)\s*\(/i.test(
          formula,
        ),
      'Use an internal arithmetic formula',
    );
    return { formula };
  }
  requireThat(
    value == null || ['string', 'boolean'].includes(typeof value) || Number.isFinite(value),
    'Unsupported cell type',
  );
  requireThat(
    String(value ?? '').length <= 32767 && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value ?? ''),
    'Invalid cell content',
  );
  return value ?? null;
}

export function sheetName(name) {
  requireThat(
    typeof name === 'string' &&
      name.trim() &&
      !/[*?:\\/\[\]\x00-\x1f]/.test(name) &&
      !/^'|'$/.test(name.trim()) &&
      name.trim().length <= 31,
    'Invalid worksheet name',
  );
  return name.trim();
}

export function workbookParts(files) {
  const book = xmlDoc(files['xl/workbook.xml']);
  const rels = xmlDoc(files['xl/_rels/workbook.xml.rels']);
  const targets = new Map(
    Array.from(rels.getElementsByTagNameNS('*', 'Relationship'), (el) => [
      el.getAttribute('Id'),
      el.getAttribute('Target'),
    ]),
  );
  const worksheets = elements(book, 'sheet');
  requireThat(worksheets.length > 0 && worksheets.length <= 128, 'Unsupported number of worksheets');
  const tabs = worksheets.map((sheet) => {
    const target = targets.get(sheet.getAttributeNS(relations, 'id'));
    requireThat(target, 'Worksheet relationship missing');
    const path = posix.resolve('/xl', target).slice(1);
    requireThat(path.startsWith('xl/worksheets/') && files[path], 'Unsupported worksheet location');
    return { path, name: sheet.getAttribute('name') };
  });
  const date1904 = elements(book, 'workbookPr')[0]?.getAttribute('date1904');
  return { tabs, epoch1904: date1904 === '1' || date1904 === 'true' };
}
