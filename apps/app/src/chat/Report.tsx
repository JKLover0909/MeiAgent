import { ChartNoAxesColumn } from 'lucide-react';
import { useLocale } from '../locale';
import type { Report } from '../types';

export function Calculation({ report }: { report: Report }) {
  const { t, lang } = useLocale();
  const number = new Intl.NumberFormat(lang, { maximumSignificantDigits: 15 });
  const operations: Record<string, string> = {
    sum: t('Tổng', 'Sum', '合計'),
    average: t('Trung bình', 'Average', '平均'),
    count: t('Số lượng', 'Count', '個数'),
    min: t('Nhỏ nhất', 'Minimum', '最小'),
    max: t('Lớn nhất', 'Maximum', '最大'),
    distinct: t('Không trùng', 'Distinct', '一意'),
  };
  const rows = t('Số dòng', 'Rows', '行数');
  return (
    <details className="calculation">
      <summary>
        <ChartNoAxesColumn />
        {t('Kiểm tra phép tính', 'Calculation details', '計算の詳細')} · {operations[report.operation]}{' '}
        {report.column}
      </summary>
      {report.evidence.map((input, i) => (
        <div key={i} className="evidence">
          <strong>
            {input.path.split('/').at(-1)} · {input.sheet} {input.first}–{input.last}
          </strong>
          <small>
            {t('Đã dùng', 'Used', '使用')} {input.used}/{input.matched} ·{' '}
            {t('Không hợp lệ hoặc trống', 'Invalid or empty', '無効または空欄')} {input.nonNumeric}
          </small>
        </div>
      ))}
      <div className="table-scroll">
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
                <td>{number.format(item.value)}</td>
                <td>{number.format(item.rows)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {report.groups > report.results.length && (
        <small>
          {report.results.length}/{report.groups}
        </small>
      )}
    </details>
  );
}
