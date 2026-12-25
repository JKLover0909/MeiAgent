import { strToU8 } from 'fflate';
import { packOffice } from '../documents/archive.mjs';
import { requireThat } from '../protocol/errors.mjs';
import { column } from './analysis.mjs';
import { checkedValue, sheetName, MAX_CELLS, MAX_COLUMNS, MAX_ROWS, ns, relations } from './format.mjs';

const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const relNs = 'http://schemas.openxmlformats.org/package/2006/relationships';
const spreadsheet = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
function escape(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\r', '&#13;');
}
const xml = (body) => strToU8(header + body);
const link = (index, kind, path) =>
  `<Relationship Id="rId${index}" Type="${relations}/${kind}" Target="${path}"/>`;
const override = (path, kind) =>
  `<Override PartName="/xl/${path}" ContentType="${spreadsheet}${kind}+xml"/>`;

function renderCell(value, address, heading) {
  const style = heading ? ' s="1"' : '';
  const cell = `<c r="${address}"${style}`;
  if (value === null) return cell + '/>';
  if (typeof value === 'object') return cell + '><f>' + escape(value.formula) + '</f></c>';
  if (typeof value === 'string')
    return cell + ' t="inlineStr"><is><t xml:space="preserve">' + escape(value) + '</t></is></c>';
  if (typeof value === 'boolean') return cell + ' t="b"><v>' + Number(value) + '</v></c>';
  return cell + '><v>' + value + '</v></c>';
}
function worksheet(rows, budget) {
  requireThat(
    rows?.length && rows.length <= MAX_ROWS && rows[0]?.length,
    'A worksheet needs a header row',
  );
  const widths = [];
  const data = rows.map((row, index) => {
    budget.cells += row.length;
    requireThat(row.length <= MAX_COLUMNS && budget.cells <= MAX_CELLS, 'Too many spreadsheet cells');
    const cells = Array.from(row, (input, c) => {
      const value = checkedValue(input);
      const size = typeof value === 'object' ? 13 : String(value).length + 3;
      widths[c] = Math.max(widths[c] || 11, Math.min(52, size));
      return renderCell(value, column(c) + (index + 1), index === 0);
    }).join('');
    budget.xml += Buffer.byteLength(cells);
    requireThat(budget.xml < 72 * 1024 * 1024, 'Workbook exceeds the size limit');
    return `<row r="${index + 1}"${index === 0 ? ' ht="23" customHeight="1"' : ''}>${cells}</row>`;
  });
  const widthsXml = widths
    .map((width, c) => `<col min="${c + 1}" max="${c + 1}" width="${width}" customWidth="1"/>`)
    .join('');
  return xml(`<worksheet xmlns="${ns}">
    <dimension ref="A1:${column(widths.length - 1)}${rows.length}"/>
    <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
    <cols>${widthsXml}</cols>
    <sheetData>${data.join('')}</sheetData>
    <autoFilter ref="A1:${column(rows[0].length - 1)}${rows.length}"/>
  </worksheet>`);
}

const styles = xml(`<styleSheet xmlns="${ns}">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF145C51"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">
      <alignment vertical="center"/>
    </xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`);

export async function createWorkbook({ sheets }) {
  requireThat(sheets?.length > 0 && sheets.length <= 32, 'Choose between 1 and 32 worksheets');
  const budget = { cells: 0, xml: 0 };
  const parts = { 'xl/styles.xml': styles };
  const names = new Set(),
    tabs = [],
    relationships = [],
    types = [];
  for (const [index, sheet] of sheets.entries()) {
    const title = sheetName(sheet.name);
    const key = title.toLowerCase();
    requireThat(!names.has(key), 'Each sheet needs its own name');
    names.add(key);
    const id = index + 1;
    const path = `worksheets/sheet${id}.xml`;
    tabs.push(`<sheet name="${escape(title)}" sheetId="${id}" r:id="rId${id}"/>`);
    parts['xl/' + path] = worksheet(sheet.rows, budget);
    relationships.push(link(id, 'worksheet', path));
    types.push(override(path, 'worksheet'));
  }
  types.push(override('workbook.xml', 'sheet.main'), override('styles.xml', 'styles'));
  relationships.push(link(sheets.length + 1, 'styles', 'styles.xml'));
  parts['[Content_Types].xml'] =
    xml(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>${types.join('')}
  </Types>`);
  parts['_rels/.rels'] = xml(
    `<Relationships xmlns="${relNs}">${link(1, 'officeDocument', 'xl/workbook.xml')}</Relationships>`,
  );
  parts['xl/_rels/workbook.xml.rels'] = xml(
    `<Relationships xmlns="${relNs}">${relationships.join('')}</Relationships>`,
  );
  parts['xl/workbook.xml'] = xml(`<workbook xmlns="${ns}" xmlns:r="${relations}">
    <bookViews><workbookView activeTab="0"/></bookViews><sheets>${tabs.join('')}</sheets>
    <calcPr calcId="0" fullCalcOnLoad="1" forceFullCalc="1"/>
  </workbook>`);
  return packOffice(parts);
}
