import { z } from 'zod';
import { requireThat } from '../protocol/errors.mjs';
import { validPath, extension, fingerprint } from '../workspace/files.mjs';
import { plainText, preview, searchDocuments } from '../documents/read.mjs';
import { createWord, createSlides, editOffice } from '../documents/office.mjs';
import { createWorkbook, editWorkbook } from '../workbook/sheets.mjs';
import { parseWorkbook } from '../workbook/read.mjs';
import { calculate, calculationSheets, previewSheet } from '../workbook/analysis.mjs';
import { compareSheets, comparisonSheets } from '../workbook/compare.mjs';

const path = z.string().min(1).max(800);
const value = z.union([z.string().max(32767), z.number(), z.boolean(), z.null()]);
const row = z.array(value.or(z.object({ formula: z.string().max(1000) }))).max(512);
const table = z.array(row).min(1);
const sheet = z.string().min(1).max(31).optional();
const replacements = z
  .array(
    z.object({
      find: z.string().min(1),
      replace: z.string(),
      slide: z.number().int().positive().optional(),
    }),
  )
  .min(1)
  .max(100);
const chart = z.object({
  label: z.string().optional(),
  labels: z.array(z.string()).min(1).max(36),
  values: z.array(z.number()).min(1).max(36),
});
const filter = z.object({
  column: z.string(),
  op: z.enum(['eq', 'ne', 'contains', 'gt', 'ge', 'lt', 'le']),
  value,
});
const comparisonSource = z.object({
  path,
  sheet,
  key: z.string().min(1),
  column: z.string().min(1),
  unit: z.string().min(1).optional(),
  headerRow: z.number().int().positive().optional(),
  filters: z.array(filter).max(20).optional(),
});
const binary = /\.(?:docx|pptx|xlsx|pdf|png|gif|jpe?g|webp|zip|xls|doc|ppt|tar|gz|ttf|woff2?)$/i;

function checkType(name, allowed) {
  validPath(name);
  requireThat(allowed.includes(extension(name)), 'Expected ' + allowed.join(' or '));
}
function sourceFile(ctx, name) {
  const attachment = ctx.references.get(name);
  if (!attachment) return ctx.space.read(name);
  return attachment.bytes ?? ctx.db.attachment(ctx.thread.id, attachment.id).bytes;
}
function source(ctx, path, location) {
  const attachment = ctx.references.get(path);
  ctx.emit({
    type: 'source',
    source: attachment
      ? { label: attachment.name, attachmentId: attachment.id, location }
      : { label: path, path, location },
  });
}

function reviewText(args) {
  let str;
  if (typeof args === 'string') str = args;
  else if (args?.content)
    str = [
      args.title,
      args.content,
      args.table?.map((row) => row.join('\t')).join('\n'),
      args.chart && JSON.stringify(args.chart, null, 2),
    ]
      .filter(Boolean)
      .join('\n\n');
  else if (args?.sheets)
    str = args.sheets
      .map(
        (sheet) =>
          '[' +
          sheet.name +
          ']\n' +
          sheet.rows
            .map((row) =>
              row.map((cell) => (cell?.formula ? '=' + cell.formula : (cell ?? ''))).join('\t'),
            )
            .join('\n'),
      )
      .join('\n\n');
  else if (args?.slides)
    str = args.slides
      .map((slide, index) =>
        [
          index + 1 + '. ' + slide.title,
          ...(slide.points || []),
          slide.notes,
          slide.chart && JSON.stringify(slide.chart),
        ]
          .filter(Boolean)
          .join('\n'),
      )
      .join('\n\n');
  else if (args?.replacements || Array.isArray(args)) {
    str = (args.replacements || args)
      .map((item) =>
        [item.slide && '[' + item.slide + ']', '− ' + item.find, '+ ' + item.replace]
          .filter(Boolean)
          .join('\n'),
      )
      .join('\n\n');
  } else str = JSON.stringify(args, null, 2);
  return str.length > 12000 ? str.slice(0, 12000) + '\n… [' + str.length + ']' : str;
}

async function save(ctx, target, bytes, original, detail) {
  validPath(target);
  const previous = original === undefined ? ctx.space.current(target) : original;
  const digest = previous ? fingerprint(previous) : null;
  const decision = await ctx.approvals.decide(ctx, {
    kind: previous ? 'edit' : 'create',
    path: target,
    detail: reviewText(detail),
    size: bytes.length,
  });
  ctx.signal.throwIfAborted();
  const copy = decision === 'copy';
  const result = ctx.space.write(copy ? ctx.space.unused(target) : target, bytes, copy ? null : digest);
  ctx.emit({ type: 'artifact', artifact: result });
  return result;
}

async function edit(ctx, args, type) {
  checkType(ctx.references.get(args.path)?.name ?? args.path, ['.' + type]);
  const bytes = sourceFile(ctx, args.path);
  const target = args.output || args.path;
  checkType(target, ['.' + type]);
  const inputIsAttachment = ctx.references.has(args.path);
  requireThat(!inputIsAttachment || args.output, 'Specify a workspace output for an attachment');
  const existing = target === args.path ? bytes : ctx.space.current(target);
  const result =
    type === 'xlsx'
      ? { bytes: editWorkbook(bytes, args), count: args.changes.length }
      : editOffice(bytes, type, args.replacements);
  const saved = await save(ctx, target, result.bytes, existing, args);
  return { ...saved, changes: result.count };
}
function workbook(ctx, name, sheetName) {
  const file = ctx.references.get(name)?.name || name;
  const ext = extension(file);
  requireThat(['.csv', '.tsv', '.xlsx'].includes(ext), 'Select an XLSX, CSV or TSV file');
  const tabs = parseWorkbook(sourceFile(ctx, name), ext.slice(1));
  const tab = sheetName ? tabs.find((item) => item.name === sheetName) : tabs[0];
  requireThat(tab, 'Worksheet not found');
  return { tabs, tab };
}

// Stream one worksheet into the accumulator at a time, even for large multi-file tasks.
function* calculationInputs(ctx, { paths, sheet }) {
  for (const path of paths) {
    ctx.signal.throwIfAborted();
    const { tab } = workbook(ctx, path, sheet);
    yield { path, sheet: tab };
  }
}
function requireText(path) {
  validPath(path);
  requireThat(
    !binary.test(path) && !/\.(?:bat|cmd|ps1|js|wsf|desktop|app|application|inf|hta|msc)$/i.test(path),
    'Use a supported text format',
  );
}
async function inspectDocument(ctx, { path, start = 1, limit = 60, render = false }) {
  const view = await preview(path, sourceFile(ctx, path), {
    start,
    limit,
    render: render && ctx.settings.sendImages,
    scans: ctx.settings.sendImages,
    signal: ctx.signal,
  });
  const units = view.units.map(({ image, pictures = [], ...unit }) => {
    if (image || pictures.length) {
      requireThat(ctx.settings.sendImages, 'Image input is disabled');
      for (const data of (image ? [image] : pictures).slice(0, 6))
        ctx.images.push({ label: path + ' ' + unit.label, image: data });
    }
    return unit;
  });
  const location = units.length
    ? [units[0].label, units.at(-1).label].filter((s, i, arr) => arr.indexOf(s) === i).join(' – ')
    : '';
  source(ctx, path, location);
  return { path, total: view.total, units, sheets: view.sheets };
}

async function presentCalculation(ctx, report, { output, resultOffset = 0 }, makeSheets) {
  for (const item of report.evidence) {
    const attachment = ctx.references.get(item.path);
    if (attachment) item.attachmentId = attachment.id;
    if (item.first <= item.last) source(ctx, item.path, item.sheet + '!' + item.first + '–' + item.last);
  }
  const { results: allResults, ...details } = report;
  const groups = allResults.length;
  const results = [];
  let size = JSON.stringify(details).length;
  for (const item of allResults.slice(resultOffset, resultOffset + 100)) {
    size += JSON.stringify(item).length + 1;
    if (results.length && size > 21500) break;
    results.push(item);
  }
  const end = resultOffset + results.length;
  const summary = { ...details, groups, resultOffset, nextOffset: end < groups ? end : undefined };
  ctx.emit({ type: 'calculation', report: { ...summary, results } });
  let file;
  if (output) {
    requireThat(ctx.mode !== 'read', 'Read-only mode');
    checkType(output, ['.xlsx']);
    requireThat(
      !report.evidence.some((item) => item.path.toLowerCase() === output.toLowerCase()),
      'Use a different name for the result workbook',
    );
    const current = ctx.space.current(output);
    const sheets = makeSheets();
    const bytes = await createWorkbook({ sheets });
    file = await save(ctx, output, bytes, current, {
      sheets: sheets.map((s) => ({ ...s, rows: s.rows.slice(0, 100) })),
    });
  }
  return { file, ...summary, results };
}

export function addFileTools(add, ctx) {
  add(
    'list_files',
    'List names in a project folder. The root is an empty string.',
    { folder: z.string().optional() },
    ({ folder }) => ({
      files: ctx.space
        .list(folder === '.' || folder === './' ? '' : folder)
        .slice(0, 300)
        .map(({ name, folder, size }) => ({ name, folder, size })),
    }),
  );
  add(
    'find_files',
    'Find files by a name fragment across the project.',
    { name: z.string().max(150) },
    ({ name }) => ({
      files: ctx.space
        .walk()
        .filter((f) => f.name.toLowerCase().includes(name.toLowerCase()))
        .slice(0, 100)
        .map((f) => f.path),
    }),
  );
  add(
    'read_file',
    'Read text, code, DOCX paragraphs and table rows, PPTX slides and notes, tabular rows, images or PDF pages. Indices start at 1. Use render for embedded Office pictures or PDF page images.',
    {
      path,
      start: z.number().int().positive().optional(),
      limit: z.number().int().min(1).max(200).optional(),
      render: z.boolean().optional(),
    },
    (args) => inspectDocument(ctx, args),
  );

  add(
    'document_search',
    'Search terms across documents and code, with citations. Optionally restrict to named project files.',
    {
      query: z.string().min(1).max(300),
      paths: z.array(path).max(100).optional(),
    },
    async (args) => {
      const result = await searchDocuments(ctx.space, args.query, {
        paths: args.paths,
        resolveAttachment: (name) => (ctx.references.has(name) ? sourceFile(ctx, name) : undefined),
        signal: ctx.signal,
      });
      for (const item of result.matches.slice(0, 12)) source(ctx, item.path, item.label);
      return result;
    },
  );
  add(
    'write_text',
    'Create a UTF-8 document, diagram, self-contained HTML or code file. Use edit_text for edits.',
    {
      path,
      content: z.string().max(600000),
    },
    (args) => {
      requireText(args.path);
      requireThat(!ctx.space.current(args.path), 'File exists. Use edit_text or choose a new name.');
      return save(ctx, args.path, Buffer.from(args.content), null, args.content);
    },
    true,
  );

  add(
    'edit_text',
    'Apply exact text replacements in order. Optionally save a separate copy.',
    {
      path,
      replacements,
      output: path.optional(),
    },
    (args) => {
      const target = args.output || args.path;
      requireText(target);
      requireThat(!ctx.references.has(target), 'Specify a workspace output for an attachment');
      const original = sourceFile(ctx, args.path);
      let text = plainText(original);
      for (const { find, replace } of args.replacements) {
        requireThat(text.includes(find), 'Exact text not found');
        const pieces = text.split(find);
        requireThat(
          (pieces.length - 1) * (replace.length - find.length) + text.length <= 2000000,
          'Edit is too large',
        );
        text = pieces.join(replace);
      }
      return save(
        ctx,
        target,
        Buffer.from(text),
        target === args.path ? original : ctx.space.current(target),
        args.replacements,
      );
    },
    true,
  );
  add(
    'file_move',
    'Move a file within this workspace, to a new name only.',
    { path, destination: path },
    async (args) => {
      validPath(args.destination);
      requireThat(extension(args.path) === extension(args.destination), 'Keep the file extension');
      const digest = fingerprint(ctx.space.read(args.path));
      await ctx.approvals.decide(ctx, { kind: 'move', ...args });
      const result = ctx.space.move(args.path, args.destination, digest);
      ctx.emit({ type: 'artifact', artifact: result });
      return result;
    },
    true,
  );
  add(
    'file_trash',
    'Send a file to the recoverable workspace trash.',
    { path },
    async (args) => {
      const digest = fingerprint(ctx.space.read(args.path));
      await ctx.approvals.decide(ctx, { kind: 'trash', ...args });
      return ctx.space.trash(args.path, digest);
    },
    true,
  );

  add(
    'docx_write',
    'Create a Word document. Use # headings, - bullets, **bold** runs, and an optional table.',
    {
      path,
      title: z.string().max(240).optional(),
      content: z.string().max(150000),
      table: z.array(z.array(value)).optional(),
      chart: chart.optional(),
    },
    async (args) => {
      checkType(args.path, ['.docx']);
      const current = ctx.space.current(args.path);
      return save(ctx, args.path, await createWord(args), current, args);
    },
    true,
  );
  add(
    'pptx_write',
    'Create a widescreen PowerPoint deck. Supply concise points, speaker notes and optional column charts.',
    {
      path,
      title: z.string().optional(),
      slides: z
        .array(
          z.object({
            title: z.string().min(1).max(300),
            points: z.array(z.string()).max(15).optional(),
            notes: z.string().optional(),
            chart: chart.optional(),
          }),
        )
        .min(1)
        .max(60),
    },
    async (args) => {
      checkType(args.path, ['.pptx']);
      const current = ctx.space.current(args.path);
      return save(ctx, args.path, await createSlides(args), current, args);
    },
    true,
  );
  for (const type of ['docx', 'pptx']) {
    add(
      type + '_edit',
      'Replace exact text in a ' +
        type +
        ' file. Keep its formatting, media and tables. Optional output for a copy.',
      {
        path,
        replacements,
        output: path.optional(),
      },
      (args) => edit(ctx, args, type),
      true,
    );
  }

  add(
    'spreadsheet_write',
    'Create an Excel workbook with headers. A formula cell is an object with a formula property.',
    {
      path,
      sheets: z
        .array(z.object({ name: z.string(), rows: table }))
        .min(1)
        .max(32),
    },
    async (args) => {
      checkType(args.path, ['.xlsx']);
      const current = ctx.space.current(args.path);
      return save(ctx, args.path, await createWorkbook(args), current, args);
    },
    true,
  );
  add(
    'spreadsheet_edit',
    'Edit Excel cells by A1 address. Use null to clear an existing value.',
    {
      path,
      sheet,
      output: path.optional(),
      changes: z
        .array(z.object({ address: z.string(), value: value.or(z.object({ formula: z.string() })) }))
        .min(1)
        .max(5000),
    },
    (args) => edit(ctx, args, 'xlsx'),
    true,
  );
  add(
    'spreadsheet_read',
    'Read headers and a window of rows from Excel, CSV or TSV. Start at row 1.',
    {
      path,
      sheet,
      start: z.number().int().positive().optional(),
      limit: z.number().int().min(1).max(150).optional(),
    },
    async ({ path, sheet, start = 1, limit = 25 }) => {
      const { tabs, tab } = workbook(ctx, path, sheet);
      const result = previewSheet(tab, start - 1, limit, 64);
      source(ctx, path, tab.name + '!' + start + '–' + (start + result.rows.length - 1));
      return { ...result, tabs: tabs.map((tab) => ({ name: tab.name, rows: tab.rows.length })) };
    },
  );
  add(
    'spreadsheet_calculate',
    'Aggregate full sheets by group and unit. Set unit to the currency or measurement column. Never combine different units. Use header names or @A addresses. Page with resultOffset=nextOffset. Optional XLSX export includes all groups and sources.',
    {
      paths: z.array(path).min(1).max(25),
      resultOffset: z.number().int().min(0).max(10000).optional(),
      sheet,
      column: z.string().optional(),
      groupBy: z.string().optional(),
      unit: z.string().min(1).optional(),
      operation: z.enum(['sum', 'count', 'average', 'min', 'max', 'distinct']),
      headerRow: z.number().int().positive().optional(),
      filters: z.array(filter).max(20).optional(),
      output: path.optional(),
    },
    async (args) => {
      const report = calculate(calculationInputs(ctx, args), args);
      return presentCalculation(ctx, report, args, () => calculationSheets(report));
    },
  );
  add(
    'spreadsheet_compare',
    'Reconcile full tables by key. Report actual minus baseline, percent change, and exceptions. Repeated keys are flagged unless duplicates=sum. Match units. Page with resultOffset=nextOffset. Optional XLSX export includes all keys.',
    {
      baseline: comparisonSource,
      actual: comparisonSource,
      resultOffset: z.number().int().min(0).max(10000).optional(),
      duplicates: z.enum(['flag', 'sum']).optional(),
      tolerance: z.number().nonnegative().optional(),
      output: path.optional(),
    },
    async (args) => {
      const inputs = [];
      for (const input of [args.baseline, args.actual]) {
        ctx.signal.throwIfAborted();
        const { tab } = workbook(ctx, input.path, input.sheet);
        inputs.push({ ...input, sheet: tab });
      }
      const report = compareSheets(inputs[0], inputs[1], args);
      return presentCalculation(ctx, report, args, () => comparisonSheets(report));
    },
  );
}
