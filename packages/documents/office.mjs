import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  ImageRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  Footer,
  PageNumber,
  AlignmentType,
} from 'docx';
import Pptx from 'pptxgenjs';
import { officeParts, xmlDoc, xmlBytes, packOffice } from './archive.mjs';
import { requireThat } from '../protocol/errors.mjs';

const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const slidesNamespace = 'http://schemas.openxmlformats.org/drawingml/2006/main';

function sections(files, format) {
  return Object.keys(files)
    .filter((name) =>
      format === 'docx'
        ? /^word\/(?:document|header\d+|footer\d+|footnotes|endnotes)\.xml$/.test(name)
        : /^ppt\/slides\/slide\d+\.xml$/.test(name),
    )
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}
function groups(doc, format) {
  const ns = format === 'docx' ? wordNamespace : slidesNamespace;
  return Array.from(doc.getElementsByTagNameNS(ns, 'p'), (p) =>
    Array.from(p.getElementsByTagNameNS(ns, 't')),
  );
}

export function readOffice(bytes, format) {
  const parts = officeParts(bytes);
  const units = [];
  for (const name of sections(parts, format)) {
    const blocks = groups(xmlDoc(parts[name]), format);
    const slide = Number(name.match(/slide(\d+)/)?.[1]);
    if (format === 'pptx') {
      const body = blocks.map((group) => group.map((node) => node.textContent).join('')).join('\n');
      const notes = parts['ppt/notesSlides/notesSlide' + slide + '.xml'];
      const notesText = notes
        ? groups(xmlDoc(notes), format)
            .flat()
            .map((n) => n.textContent)
            .join(' ')
        : '';
      units.push({ label: 'Slide ' + slide, text: body, ...(notesText ? { notes: notesText } : {}) });
    } else {
      const title = name === 'word/document.xml' ? '¶' : name.split('/')[1].replace('.xml', '') + ' ¶';
      blocks.forEach((group, index) => {
        const text = group.map((node) => node.textContent).join('');
        if (text.trim()) units.push({ label: title + (index + 1), text });
      });
    }
  }
  requireThat(units.length, 'Document has no readable text');
  return units;
}

// Replace matches right-to-left using the original run offsets. Untouched runs keep their
// formatting and all non-text parts of the package (pictures, tables, notes) survive the edit.
function replaceRuns(nodes, find, replacement) {
  const starts = [];
  let text = '';
  for (const node of nodes) {
    starts.push(text.length);
    text += node.textContent;
  }
  const matches = [];
  for (let i = text.indexOf(find); i !== -1; i = text.indexOf(find, i + find.length)) matches.push(i);
  for (const begin of matches.reverse()) {
    const end = begin + find.length;
    for (let i = 0; i < nodes.length; i++) {
      const left = starts[i],
        right = starts[i + 1] ?? text.length;
      if (right <= begin || left >= end || right === left) continue;
      const old = nodes[i].textContent;
      const before = old.slice(0, Math.max(0, begin - left));
      const after = old.slice(Math.max(0, end - left));
      nodes[i].textContent = before + (left <= begin ? replacement : '') + after;
      if (/^\s|\s$/.test(nodes[i].textContent))
        nodes[i].setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
    }
  }
  return matches.length;
}

export function editOffice(bytes, format, replacements) {
  const files = officeParts(bytes, { editing: true });
  let count = 0;
  for (const name of sections(files, format)) {
    const doc = xmlDoc(files[name]);
    const paragraphs = groups(doc, format);
    let changed = 0;
    for (const { find, replace, slide } of replacements) {
      requireThat(
        typeof find === 'string' && find.length && typeof replace === 'string',
        'Specify text to find and replace',
      );
      if (slide && name !== 'ppt/slides/slide' + slide + '.xml') continue;
      for (const nodes of paragraphs) changed += replaceRuns(nodes, find, replace);
    }
    if (changed) files[name] = xmlBytes(doc);
    count += changed;
  }
  requireThat(count, 'Text not found. Check the wording and slide number.');
  return { bytes: packOffice(files), count };
}

function paragraph(line) {
  const heading = /^(#{1,3})\s+(.+)$/.exec(line);
  if (heading)
    return new Paragraph({
      text: heading[2],
      heading: [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][
        heading[1].length - 1
      ],
      spacing: { before: 260, after: 130 },
    });
  const list = /^[-*]\s+/.test(line);
  return new Paragraph({
    children: line
      .replace(/^[-*]\s+/, '')
      .split('**')
      .map((text, index) => new TextRun({ text, bold: index % 2 === 1 })),
    ...(list ? { bullet: { level: 0 } } : {}),
    spacing: { after: 130, line: 310 },
  });
}

async function wordChart({ label, values, labels }) {
  requireThat(
    values.length === labels.length && values.length > 0 && values.every(Number.isFinite),
    'Check chart data',
  );
  const { createCanvas } = await import('@napi-rs/canvas');
  const height = 100 + values.length * 50;
  const canvas = createCanvas(1050, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 1050, height);
  ctx.font = 'bold 29px sans-serif';
  ctx.fillStyle = '#163831';
  ctx.fillText(label || '', 24, 45, 1000);
  const min = Math.min(0, ...values),
    range = Math.max(0, ...values) - min || 1;
  const origin = 290 - (min * 590) / range;
  ctx.font = '22px sans-serif';
  values.forEach((value, i) => {
    const y = 76 + i * 50;
    ctx.fillStyle = '#223b35';
    ctx.fillText(labels[i], 24, y + 22, 250);
    ctx.fillStyle = value < 0 ? '#b95e41' : '#10836b';
    ctx.fillRect(origin, y, (590 * value) / range, 30);
    ctx.fillStyle = '#223b35';
    ctx.fillText(String(value), 904, y + 22, 120);
  });
  return new Paragraph({
    children: [
      new ImageRun({
        type: 'png',
        data: canvas.toBuffer('image/png'),
        transformation: { width: 525, height: height / 2 },
        altText: {
          title: label || 'Chart',
          description: labels.map((v, i) => v + ' ' + values[i]).join(', '),
          name: 'Chart',
        },
      }),
    ],
  });
}

export async function createWord({ title, content, table = [], chart }) {
  const children = [];
  if (title)
    children.push(new Paragraph({ text: title, heading: HeadingLevel.TITLE, spacing: { after: 320 } }));
  children.push(...content.replace(/\r\n/g, '\n').split('\n').map(paragraph));
  if (table.length) {
    const cols = Math.max(...table.map((row) => row.length));
    requireThat(cols > 0 && cols <= 30 && table.length <= 1000, 'Table is too large');
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: table.map(
          (row, index) =>
            new TableRow({
              tableHeader: index === 0,
              children: Array.from(
                { length: cols },
                (_, c) =>
                  new TableCell({
                    shading: { fill: index === 0 ? '155D51' : index % 2 === 0 ? 'F0F5F4' : 'FFFFFF' },
                    margins: { top: 95, bottom: 95, left: 110, right: 110 },
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: String(row[c] ?? ''),
                            bold: index === 0,
                            color: index === 0 ? 'FFFFFF' : '182927',
                          }),
                        ],
                      }),
                    ],
                  }),
              ),
            }),
        ),
      }),
    );
  }
  if (chart) children.push(await wordChart(chart));
  const footer = new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: '72837C' })],
      }),
    ],
  });
  const doc = new Document({
    creator: 'MeiAgent',
    title,
    styles: { default: { document: { run: { font: 'Arial', size: 23, color: '1C2928' } } } },
    sections: [{ footers: { default: footer }, children }],
  });
  const bytes = await Packer.toBuffer(doc);
  officeParts(bytes, { editing: true });
  return bytes;
}

export async function createSlides({ title, slides }) {
  requireThat(slides.length > 0 && slides.length <= 60, 'Use between 1 and 60 slides');
  const deck = new Pptx();
  deck.layout = 'LAYOUT_WIDE';
  deck.author = 'MeiAgent';
  deck.company = '';
  deck.title = title || slides[0].title;
  deck.theme = { headFontFace: 'Arial', bodyFontFace: 'Arial', lang: 'vi-VN' };
  const ink = '15332F',
    accent = '087A65',
    paper = 'F8FAF8';
  for (const [index, section] of slides.entries()) {
    const slide = deck.addSlide();
    const dark = index === 0 && !section.chart;
    slide.background = { color: dark ? ink : paper };
    const color = dark ? 'FFFFFF' : ink;
    slide.addShape(deck.ShapeType.rect, {
      x: 0.78,
      y: 0.68,
      w: 0.75,
      h: 0.08,
      fill: { color: dark ? '9BF3C7' : accent },
      line: { transparency: 100 },
    });
    slide.addText(section.title, {
      x: 0.72,
      y: 0.96,
      w: 11.95,
      h: 1.2,
      bold: true,
      color,
      fontSize: dark ? 39 : 33,
      fit: 'shrink',
      margin: 0,
    });
    const lines = section.points || [];
    if (lines.length)
      slide.addText(
        lines.map((line) => ({ text: line, options: { breakLine: true, bullet: { indent: 20 } } })),
        {
          x: 0.78,
          y: 2.47,
          w: section.chart ? 5.25 : 11.75,
          h: 3.95,
          fontSize: 22,
          paraSpaceAfter: 18,
          color,
          valign: 'top',
          margin: 0.04,
          fit: 'shrink',
        },
      );
    if (section.chart) {
      const chart = section.chart;
      requireThat(
        chart.values.length > 0 &&
          chart.values.length === chart.labels.length &&
          chart.values.every(Number.isFinite),
        'Check chart values',
      );
      slide.addChart(
        deck.ChartType.bar,
        [{ name: chart.label || section.title, labels: chart.labels, values: chart.values }],
        {
          x: lines.length ? 6.1 : 0.75,
          y: 2.25,
          w: lines.length ? 6.5 : 11.8,
          h: 4.3,
          barDir: 'col',
          chartColors: [accent],
          showValue: true,
          showLegend: false,
          showTitle: false,
          catAxisLabelFontSize: 12,
          valAxisLabelFontSize: 11,
          showCatName: false,
        },
      );
    }
    if (section.notes) slide.addNotes(section.notes);
    slide.addText(String(index + 1) + ' / ' + slides.length, {
      x: 11.1,
      y: 6.9,
      w: 1.45,
      h: 0.25,
      color: dark ? 'CAE6D6' : '68837C',
      fontSize: 11,
      align: 'right',
    });
  }
  const bytes = Buffer.from(await deck.write({ outputType: 'nodebuffer', compression: true }));
  officeParts(bytes, { editing: true });
  return bytes;
}
