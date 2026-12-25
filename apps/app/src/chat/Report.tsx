import { ChartNoAxesColumn } from 'lucide-react';
import { useLocale } from '../locale';
import type { Comparison, ComparisonSide, InputEvidence, Report } from '../types';
import { useDesk } from '../desk';

function SourceAmount({
  side,
  evidence,
  format,
}: {
  side: ComparisonSide;
  evidence: InputEvidence;
  format: Intl.NumberFormat;
}) {
  const { preview, chat } = useDesk();
  const { t } = useLocale();
  const amount = side.value === null ? '—' : format.format(side.value);
  if (!side.lines.length) return <>—</>;
  const file = evidence.attachmentId
    ? {
        attachmentId: evidence.attachmentId,
        thread: chat.thread.id,
        label: evidence.path.split('/').at(-1),
      }
    : { path: evidence.path };
  return (
    <button
      className="source-amount"
      title={evidence.sheet + '!' + side.lines.join(', ')}
      onClick={() => preview({ ...file, location: evidence.sheet + '!' + side.lines[0] })}
    >
      {amount}
      {!side.mixed && side.unit && ' ' + side.unit}
      <small>
        {t('Dòng', 'Row', '行')} {side.lines[0]}
        {side.count > 1 && ' +' + (side.count - 1)}
      </small>
    </button>
  );
}

function ComparisonTable({
  report,
  format,
}: {
  report: Extract<Report, { operation: 'compare' }>;
  format: Intl.NumberFormat;
}) {
  const { t } = useLocale();
  const status: Record<Comparison['status'], string> = {
    same: t('Khớp', 'Match', '一致'),
    changed: t('Chênh lệch', 'Changed', '差異'),
    baseline_only: t('Chỉ có ở bảng gốc', 'Baseline only', '基準のみ'),
    actual_only: t('Chỉ có ở bảng sau', 'Actual only', '実績のみ'),
    invalid: t('Số liệu lỗi', 'Invalid amount', '無効な数値'),
    duplicate: t('Trùng mã', 'Duplicate key', 'キー重複'),
    unit: t('Kiểm tra đơn vị', 'Check units', '単位を確認'),
  };
  return (
    <div className="table-scroll">
      <table className="comparison">
        <thead>
          <tr>
            <th>{report.groupBy}</th>
            <th>{t('Gốc', 'Baseline', '基準')}</th>
            <th>{t('Thực tế', 'Actual', '実績')}</th>
            <th>{t('Chênh lệch', 'Difference', '差異')}</th>
            <th>%</th>
            <th>{t('Kết quả', 'Result', '結果')}</th>
          </tr>
        </thead>
        <tbody>
          {report.results.map((item) => (
            <tr key={item.group}>
              <td>{item.group}</td>
              <td>
                <SourceAmount side={item.baseline} evidence={report.evidence[0]} format={format} />
              </td>
              <td>
                <SourceAmount side={item.actual} evidence={report.evidence[1]} format={format} />
              </td>
              <td>{item.difference == null ? '—' : format.format(item.difference)}</td>
              <td>{item.percent == null ? '—' : format.format(item.percent) + '%'}</td>
              <td>{status[item.status]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Calculation({ report }: { report: Report }) {
  const { t, lang } = useLocale();
  const number = new Intl.NumberFormat(lang, { maximumSignificantDigits: 15 });
  const operations: Record<string, string> = {
    compare: t('Đối chiếu', 'Compare tables', '照合'),
    sum: t('Tổng', 'Sum', '合計'),
    average: t('Trung bình', 'Average', '平均'),
    count: t('Số lượng', 'Count', '個数'),
    min: t('Nhỏ nhất', 'Minimum', '最小'),
    max: t('Lớn nhất', 'Maximum', '最大'),
    distinct: t('Không trùng', 'Distinct', '一意'),
  };
  const rows = t('Số dòng', 'Rows', '行数');
  return (
    <details className="calculation" open={report.operation === 'compare' ? true : undefined}>
      <summary>
        <ChartNoAxesColumn />
        {t('Kiểm tra phép tính', 'Calculation details', '計算の詳細')} · {operations[report.operation]}{' '}
        {report.column}
      </summary>
      {report.evidence.map((input, i) => (
        <div key={i} className="evidence">
          <strong>
            {input.path.split('/').at(-1)} · {input.sheet}{' '}
            {input.first <= input.last && input.first + '–' + input.last}{' '}
            {input.column && '· ' + input.column}
            {input.unit && ' · ' + input.unit}
          </strong>
          <small>
            {t('Đã dùng', 'Used', '使用')} {input.used}/{input.matched} ·{' '}
            {t('Không hợp lệ hoặc trống', 'Invalid or empty', '無効または空欄')} {input.nonNumeric}
            {!!input.missingKeys && (
              <>
                {' '}
                · {t('Thiếu mã', 'Missing keys', 'キーなし')} {input.missingKeys}
              </>
            )}
            {!!input.duplicateKeys && (
              <>
                {' '}
                · {t('Trùng mã', 'Duplicate keys', 'キー重複')} {input.duplicateKeys}
              </>
            )}
          </small>
        </div>
      ))}
      {report.operation === 'compare' ? (
        <>
          {(report.tolerance > 0 || report.duplicates === 'sum') && (
            <small>
              {t('Sai số cho phép', 'Tolerance', '許容差')} {number.format(report.tolerance)}
              {report.duplicates === 'sum' && ' · ' + t('Cộng theo mã', 'Total per key', 'キー別合計')}
            </small>
          )}
          <ComparisonTable report={report} format={number} />
        </>
      ) : (
        <div className="table-scroll">
          {!!report.filters?.length && (
            <small>
              {t('Bộ lọc', 'Filters', 'フィルター')}
              {' · '}
              {report.filters
                .map(({ column, op, value }) => [column, op, String(value)].join(' '))
                .join(' · ')}
            </small>
          )}
          <table>
            <thead>
              <tr>
                <th>{report.groupBy || t('Nhóm', 'Group', 'グループ')}</th>
                <th>{operations[report.operation]}</th>
                <th>{rows}</th>
              </tr>
            </thead>
            <tbody>
              {report.results.map((item, i) => (
                <tr key={i}>
                  <td>{item.group}</td>
                  <td>
                    {number.format(item.value)}
                    {item.unit && ' ' + item.unit}
                  </td>
                  <td>{number.format(item.rows)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {report.groups > report.results.length && (
        <small>
          {report.results.length
            ? (report.resultOffset ?? 0) + 1 + '–' + ((report.resultOffset ?? 0) + report.results.length)
            : 0}
          /{report.groups}
        </small>
      )}
    </details>
  );
}
