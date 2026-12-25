import { posix } from 'node:path';
import { officeParts, xmlDoc } from './archive.mjs';
import { requireThat } from '../protocol/errors.mjs';

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const draw = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const nodes = (node, name, ns = '*') => Array.from(node?.getElementsByTagNameNS(ns, name) || []);
const first = (node, name, ns = '*') => node?.getElementsByTagNameNS(ns, name)[0];

function links(files, name) {
  const directory = posix.dirname(name);
  const refs = files[posix.join(directory, '_rels', posix.basename(name) + '.rels')];
  const result = new Map();
  if (!refs) return result;
  for (const item of nodes(xmlDoc(refs), 'Relationship')) {
    const target = item.getAttribute('Target');
    if (!target || item.getAttribute('TargetMode') === 'External') continue;
    const path = posix.resolve('/', directory, target).slice(1);
    if (Object.hasOwn(files, path)) result.set(item.getAttribute('Id'), path);
  }
  return result;
}

// Both reading and editing must follow the visible order, even after PowerPoint
// has moved slides without renaming their XML parts.
export function sections(files, format) {
  if (format === 'pptx' && files['ppt/presentation.xml']) {
    const name = 'ppt/presentation.xml';
    const ids = nodes(first(xmlDoc(files[name]), 'sldIdLst'), 'sldId');
    if (ids.length) {
      const refs = links(files, name);
      const slides = ids.map((node) => refs.get(node.getAttributeNS(rel, 'id')));
      requireThat(
        slides.every((path) => /^ppt\/slides\/[^/]+\.xml$/i.test(path)) &&
          new Set(slides).size === slides.length,
        'Invalid presentation slide list',
      );
      return slides;
    }
  }
  return Object.keys(files)
    .filter((name) =>
      format === 'docx'
        ? /^word\/(?:document|header\d+|footer\d+|footnotes|endnotes)\.xml$/.test(name)
        : /^ppt\/slides\/slide\d+\.xml$/.test(name),
    )
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

export function groups(doc, format) {
  const ns = format === 'docx' ? word : draw;
  return nodes(doc, 'p', ns).map((p) => nodes(p, 't', ns));
}

function chartSeries(xml) {
  const series = [];
  for (const data of nodes(xmlDoc(xml), 'ser').slice(0, 12)) {
    const label = first(first(data, 'tx'), 'v')?.textContent || '';
    const categories = new Map();
    for (const point of nodes(first(data, 'cat'), 'pt')) {
      const index = point.getAttribute('idx');
      if (!categories.has(index)) categories.set(index, first(point, 'v')?.textContent || '');
    }
    const points = nodes(first(data, 'val'), 'pt');
    const rows = [];
    for (const point of points.slice(0, 100)) {
      const key = point.getAttribute('idx');
      const value = first(point, 'v')?.textContent?.trim();
      if (value && Number.isFinite(Number(value)))
        rows.push([categories.get(key) || String(Number(key) + 1), Number(value)]);
    }
    if (rows.length) series.push({ label, rows, truncated: points.length > 100 });
  }
  return series;
}

function graphics(node, refs, files, images) {
  const pictures = [];
  const descriptions = [];
  const charts = [];
  const drawings = nodes(node, 'blip', draw);
  for (const marker of nodes(node, 'chart').slice(0, 8)) {
    const name = refs.get(marker.getAttributeNS(rel, 'id'));
    if (/^(?:ppt|word)\/charts\/[^/]+\.xml$/.test(name)) charts.push(...chartSeries(files[name]));
  }
  if (drawings.length) {
    for (const field of [...nodes(node, 'docPr'), ...nodes(node, 'cNvPr')]) {
      const caption = [field.getAttribute('title'), field.getAttribute('descr')]
        .filter(Boolean)
        .join(' · ');
      if (caption) descriptions.push(caption);
    }
    for (const pic of drawings) {
      const name = refs.get(pic.getAttributeNS(rel, 'embed'));
      if (!/^(?:word|ppt)\/media\/[^/]+$/i.test(name)) continue;
      const image = images(files[name]);
      if (image) pictures.push(image);
    }
  }
  return {
    ...(charts.length && { charts }),
    ...(pictures.length && { pictures }),
    ...(drawings.length && { pictureCount: drawings.length }),
    ...(descriptions.length && { caption: descriptions.join('\n') }),
  };
}

function pictureSource(bytes) {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  let type;
  if (buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') type = 'png';
  else if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) type = 'jpeg';
  else if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP')
    type = 'webp';
  else if (/^GIF8[79]a$/.test(buffer.toString('ascii', 0, 6))) type = 'gif';
  if (type) return 'data:image/' + type + ';base64,' + buffer.toString('base64');
}

function readSlide(doc, files, refs, images) {
  const text = groups(doc, 'pptx')
    .map((group) => group.map((node) => node.textContent).join(''))
    .join('\n');
  const notesName = Array.from(refs.values()).find((path) => /^ppt\/notesSlides\/[^/]+\.xml$/.test(path));
  let notes = '';
  if (notesName) {
    const shapes = nodes(xmlDoc(files[notesName]), 'sp');
    notes = shapes
      .filter(
        (shape) =>
          !['sldNum', 'sldImg', 'dt', 'ftr', 'hdr'].includes(first(shape, 'ph')?.getAttribute('type')),
      )
      .flatMap((shape) => groups(shape, 'pptx'))
      .map((group) => group.map((n) => n.textContent).join(''))
      .filter(Boolean)
      .join('\n');
  }
  return { text, ...(notes && { notes }), ...graphics(doc, refs, files, images) };
}

function wordText(node) {
  return nodes(node, 't', word)
    .map((t) => t.textContent)
    .join('');
}

function wordStyle(paragraph) {
  const style = first(paragraph, 'pStyle', word)?.getAttributeNS(word, 'val')?.toLowerCase();
  if (['title', 'heading1', 'heading2', 'heading3'].includes(style)) return style;
  if (first(paragraph, 'numPr', word)) return 'list';
}

function tableRow(tr, table) {
  const cells = Array.from(tr.childNodes).filter(
    (el) => el.localName === 'tc' && el.namespaceURI === word,
  );
  const row = cells.map((col) => nodes(col, 'p', word).map(wordText).join('\n'));
  const header = first(tr, 'tblHeader', word);
  const heading = !!header && !['off', '0', 'false'].includes(header.getAttributeNS(word, 'val'));
  return { text: row.join('\t'), table, heading, row };
}

function* wordBlocks(root, combineRows) {
  let table = 0;
  function* children(parent) {
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType !== 1) continue;
      if (child.namespaceURI === word && child.localName === 'p') {
        const style = wordStyle(child);
        yield { node: child, content: { text: wordText(child), ...(style && { style }) } };
      } else if (combineRows && child.namespaceURI === word && child.localName === 'tbl') {
        table++;
        for (const tr of Array.from(child.childNodes)) {
          if (tr.localName === 'tr' && tr.namespaceURI === word)
            yield { node: tr, content: tableRow(tr, table) };
        }
      } else yield* children(child);
    }
  }
  yield* children(root);
}

export function readOffice(
  bytes,
  format,
  { start = 1, limit = 80, render = false, combineRows = false } = {},
) {
  const files = officeParts(bytes);
  const units = [];
  let bytesLeft = 10 * 1024 * 1024;
  let picturesLeft = 32;
  function images(data) {
    if (
      !render ||
      units.length < start - 1 ||
      units.length >= start - 1 + limit ||
      !picturesLeft ||
      data.length > bytesLeft
    )
      return;
    const picture = pictureSource(data);
    if (picture) {
      bytesLeft -= data.length;
      picturesLeft--;
    }
    return picture;
  }
  for (const name of sections(files, format)) {
    const doc = xmlDoc(files[name]);
    const refs = links(files, name);
    if (format === 'pptx') {
      units.push({ label: 'Slide ' + (units.length + 1), ...readSlide(doc, files, refs, images) });
    } else {
      const part = name === 'word/document.xml' ? '' : name.split('/')[1].replace('.xml', '') + ' ';
      for (const { node, content } of wordBlocks(doc, combineRows)) {
        const media = graphics(node, refs, files, images);
        if (!content.row && !content.text.trim() && !media.pictureCount && !media.charts) continue;
        units.push({ label: part + '¶' + (units.length + 1), ...content, ...media });
      }
    }
  }
  requireThat(units.length, 'Document has no readable text or pictures');
  return units;
}

export function unitText(unit) {
  const charts = unit.charts?.map(({ label, rows, truncated }) =>
    [label, ...rows.map(([name, value]) => name + ' ' + value), truncated ? '…' : '']
      .filter(Boolean)
      .join('\n'),
  );
  return [unit.text, unit.notes, unit.caption, ...(charts ?? [])].filter(Boolean).join('\n');
}
