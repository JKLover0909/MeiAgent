import { requireThat } from '../protocol/errors.mjs';
import { unitText } from '../documents/office-content.mjs';
import { readWorkbook } from '../workbook/sheets.mjs';
import { extension } from '../workspace/files.mjs';

const labels = {
  vi: [
    'Đã lưu',
    'Chưa tìm thấy kết quả.',
    'Tệp trong thư mục này',
    'Thư mục trống. Bạn có thể kéo tệp vào ô soạn tin.',
    'Công cụ cục bộ',
    'Để trò chuyện với AI, mở Cài đặt → Mô hình và thêm kết nối.',
    'Đã đọc',
    'Tệp',
    'Vị trí',
    'Nội dung',
    'Dòng',
    'Tổng',
    'Trung bình',
    'Đã ghi nhớ',
  ],
  en: [
    'Saved',
    'No matches found.',
    'Files in this folder',
    'Empty folder. Drop files into the composer.',
    'Local tools',
    'Set up a connection in Settings → Models for AI chat.',
    'Read',
    'File',
    'Location',
    'Content',
    'Rows',
    'Sum',
    'Average',
    'Saved to memory',
  ],
  ja: [
    '保存しました',
    '結果がありません。',
    'フォルダー内のファイル',
    'フォルダーは空です。入力欄にファイルをドロップできます。',
    'ローカルツール',
    'AI を使うには設定 → モデルで接続を追加してください。',
    '読み込みました',
    'ファイル',
    '位置',
    '内容',
    '行数',
    '合計',
    '平均',
    '記憶に保存しました',
  ],
};
const clean = (value) =>
  String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .slice(0, 400);
function table(headers, rows) {
  const format = (list) => '| ' + list.map(clean).join(' | ') + ' |';
  return [format(headers), format(headers.map(() => '---')), ...rows.map(format)].join('\n');
}
function help(t) {
  return (
    '### ' +
    t[4] +
    '\n\n' +
    t[5] +
    '\n\n' +
    [
      '`/list`',
      '`/read path`',
      '`/search text`',
      '`/sum data.xlsx | Amount | Group`',
      '`/sum | Amount | Group | totals.xlsx | Unit`',
      '`/compare plan.xlsx | actual.xlsx | SKU | Amount`',
      '`/write notes.md`',
      '`/word report.docx`',
      '`/excel data.xlsx`',
      '`/slides deck.pptx`',
      '`/remember text`',
    ]
      .map((label) => '- ' + label)
      .join('\n')
  );
}

export async function runLocal(ctx, text, { invoke }) {
  const t = labels[ctx.settings.language];
  const [first, ...rest] = text.split(/\r?\n/);
  const input = first.trim().match(/^\/(\w+)\s*(.*)$/);
  const action = input?.[1]?.toLowerCase();
  const arg = input?.[2]?.trim() || '';
  const content = rest.join('\n').trim();
  const firstFile = ctx.attachments[0]?.virtualPath;

  if (action === 'help') return help(t);
  if (action === 'list' || /^(list files|liệt kê tệp|ファイル一覧)$/i.test(text.trim())) {
    const { files } = await invoke('list_files', { folder: arg });
    return files.length
      ? '### ' +
          t[2] +
          '\n\n' +
          files.map((item) => '- `' + item.name + (item.folder ? '/' : '') + '`').join('\n')
      : t[3];
  }
  if (action === 'remember') {
    await invoke('remember', { note: arg });
    return t[13] + '.';
  }
  if (action === 'compare') {
    const [left, right, key, column, output] = arg.split('|').map((part) => part.trim());
    const baseline = left || firstFile;
    const actual = right || ctx.attachments[1]?.virtualPath;
    requireThat(baseline && actual && key && column, '/compare plan.xlsx | actual.xlsx | SKU | Amount');
    const { counts, groups, file } = await invoke('spreadsheet_compare', {
      baseline: { path: baseline, key, column },
      actual: { path: actual, key, column },
      output: output || undefined,
    });
    const review = groups - counts.same - counts.changed;
    const summary = {
      vi: `Đã đối chiếu **${groups}** mã. Khớp **${counts.same}**, chênh lệch **${counts.changed}**, cần kiểm tra **${review}**.`,
      en: `Compared **${groups}** keys. **${counts.same}** match, **${counts.changed}** differ, **${review}** need review.`,
      ja: `**${groups}** 件を照合しました。一致 **${counts.same}** 件、差異 **${counts.changed}** 件、要確認 **${review}** 件。`,
    };
    return summary[ctx.settings.language] + (file ? '\n\n' + t[0] + ' `' + file.path + '`.' : '');
  }
  if (action === 'sum') {
    const [path, column, groupBy, output, unit, ...extra] = arg.split('|').map((part) => part.trim());
    const paths = [path, ...rest].map((line) => line.trim()).filter(Boolean);
    if (!paths.length) paths.push(...ctx.attachments.map((file) => file.virtualPath));
    requireThat(
      paths.length && column && !extra.length,
      '/sum data.xlsx | Amount | Group | totals.xlsx | Unit',
    );
    const result = await invoke('spreadsheet_calculate', {
      operation: 'sum',
      paths,
      column,
      groupBy: groupBy || undefined,
      unit: unit || undefined,
      output: output || undefined,
    });
    const units = result.results.some((r) => r.unit);
    const language = ctx.settings.language;
    const unitLabel = { vi: 'Đơn vị', en: 'Unit', ja: '単位' };
    const excluded = result.evidence.reduce((n, source) => n + source.nonNumeric, 0);
    const lines = [];
    if (result.results.length)
      lines.push(
        table(
          [groupBy || t[11], column, ...(units ? [unitLabel[language]] : []), t[10]],
          result.results.map((r) => [
            groupBy ? r.group : t[11],
            r.value,
            ...(units ? [r.unit] : []),
            r.rows,
          ]),
        ),
      );
    else lines.push(t[1]);
    if (excluded)
      lines.push(
        {
          vi: `Đã bỏ qua ${excluded} dòng trống hoặc có giá trị không hợp lệ.`,
          en: `Skipped ${excluded} rows with empty or invalid values.`,
          ja: `空欄または無効な値の ${excluded} 行を除外しました。`,
        }[language],
      );
    if (result.nextOffset) {
      const count = result.results.length + '/' + result.groups;
      lines.push(
        {
          vi: `Hiển thị ${count} nhóm.`,
          en: `Showing ${count} groups.`,
          ja: `${count} グループを表示中。`,
        }[language],
      );
    }
    if (result.file) lines.push(t[0] + ' `' + result.file.path + '`.');
    return lines.join('\n\n');
  }
  if (['write', 'word', 'excel', 'slides'].includes(action)) {
    requireThat(arg && content, 'Enter a file name on the first line and the content on the next lines.');
    let saved;
    if (action === 'word') saved = await invoke('docx_write', { path: arg, content });
    if (action === 'write') saved = await invoke('write_text', { path: arg, content });
    if (action === 'excel') {
      const [sheet] = await readWorkbook(Buffer.from(content), content.includes('\t') ? 'tsv' : 'csv');
      const rows = sheet.rows.map((row) =>
        row.map((cell) => (/^-?(0|[1-9]\d{0,12})(\.\d+)?$/.test(cell) ? Number(cell) : cell)),
      );
      saved = await invoke('spreadsheet_write', { path: arg, sheets: [{ name: 'Data', rows }] });
    }
    if (action === 'slides') {
      const slides = content.split(/\n---[ \t]*\n/).map((block) => {
        const [title, ...lines] = block.trim().split('\n');
        return {
          title: title.replace(/^#+\s*/, ''),
          points: lines.filter(Boolean).map((line) => line.replace(/^[-*]\s*/, '')),
        };
      });
      saved = await invoke('pptx_write', { path: arg, slides });
    }
    return t[0] + ' `' + saved.path + '`.';
  }
  if (action === 'read' || (!action && firstFile)) {
    const names = arg ? [arg] : ctx.attachments.map((file) => file.virtualPath);
    requireThat(names.length, 'Select a file or specify a path');
    const results = [];
    for (const path of names) {
      const filename = ctx.attachments.find((f) => f.virtualPath === path)?.name || path;
      if (['.csv', '.xlsx', '.tsv'].includes(extension(filename))) {
        const { rows, name, total } = await invoke('spreadsheet_read', { path, limit: 16 });
        results.push(
          '### ' +
            filename +
            ' · ' +
            name +
            '\n\n' +
            t[10] +
            ': ' +
            total +
            '\n\n' +
            table(rows[0] || [], rows.slice(1)),
        );
      } else {
        const { units, total } = await invoke('read_file', { path, limit: 30 });
        const excerpt = units
          .map((unit) => ({ label: unit.label, text: unitText(unit) }))
          .filter((u) => u.text)
          .map((u) => '**' + u.label + '** ' + u.text)
          .join('\n\n');
        results.push(
          '### ' +
            filename +
            ' · ' +
            units.length +
            '/' +
            total +
            '\n\n' +
            (excerpt.slice(0, 10000) || t[5]),
        );
      }
    }
    return results.join('\n\n');
  }
  if (action && action !== 'search') return help(t);
  const query = arg || text.trim();
  if (!query || query.length > 300) return help(t);
  const result = await invoke('document_search', { query });
  if (!result.matches.length) return action ? t[1] : t[1] + '\n\n' + help(t);
  return table(
    [t[7], t[8], t[9]],
    result.matches.map((hit) => [hit.path, hit.label, hit.text]),
  );
}
