import { useLocale } from '../locale';
import type { ChartSeries, DocView, Unit } from '../types';

function Chart({ series }: { series: ChartSeries }) {
  const { t, lang } = useLocale();
  const values = series.rows.map(([, value]) => value);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const scale = Math.max(max, -min) || 1;
  const span = max / scale - min / scale || 1;
  const zero = (100 * (-min / scale)) / span;
  const number = new Intl.NumberFormat(lang, { maximumSignificantDigits: 15 });
  return (
    <figure className="office-chart">
      {series.label && <figcaption>{series.label}</figcaption>}
      {series.rows.map(([label, value], index) => {
        const width = 100 * (Math.abs(value) / scale / span);
        const left = value < 0 ? zero - width : zero;
        return (
          <div className="chart-row" key={index}>
            <span>{label}</span>
            <div aria-hidden="true">
              <i style={{ left: zero + '%' }} />
              <b
                className={value < 0 ? 'decrease' : ''}
                style={{ width: width + '%', left: left + '%' }}
              />
            </div>
            <strong>{number.format(value)}</strong>
          </div>
        );
      })}
      {series.truncated && <small>{t('100 giá trị đầu', 'First 100 values', '最初の100件')}</small>}
    </figure>
  );
}

function Graphics({ unit }: { unit: Unit }) {
  const { t } = useLocale();
  const { pictures = [], pictureCount = 0, charts = [] } = unit;
  return (
    <>
      {pictures.map((src, index) => (
        <img className="office-picture" key={index} src={src} alt={unit.caption || unit.label} />
      ))}
      {pictures.length < pictureCount && (
        <small>
          {unit.caption ||
            t(
              'Mở tệp gốc để xem các ảnh khác.',
              'Open the original file for other pictures.',
              'その他の画像は元のファイルで確認できます。',
            )}
        </small>
      )}
      {charts.map((series, index) => (
        <Chart key={index} series={series} />
      ))}
    </>
  );
}

function Slide({ unit }: { unit: Unit }) {
  const { t } = useLocale();
  const [title, ...body] = unit.text.split('\n');
  const pageNumber = /^\d+\s*\/\s*\d+$/.test(body.at(-1) || '') ? body.pop() : undefined;
  const hasVisual = !!(unit.pictureCount || unit.charts?.length);
  return (
    <article className="slide-content">
      <div className="spread">
        <small>{unit.label}</small>
        {pageNumber && <small>{pageNumber}</small>}
      </div>
      {title && <h3>{title}</h3>}
      <div className={hasVisual && body.length ? 'slide-layout' : ''}>
        {!!body.length && <p>{body.join('\n')}</p>}
        {hasVisual && (
          <div>
            <Graphics unit={unit} />
          </div>
        )}
      </div>
      {unit.notes && (
        <details>
          <summary>{t('Ghi chú', 'Notes', 'ノート')}</summary>
          <p>{unit.notes}</p>
        </details>
      )}
    </article>
  );
}

function Table({ rows }: { rows: Unit[] }) {
  return (
    <div className="table-scroll office-table">
      <table>
        <tbody>
          {rows.map((unit) => {
            const Cell = unit.heading ? 'th' : 'td';
            return (
              <tr key={unit.label}>
                <th scope="row">
                  <small>{unit.label}</small>
                </th>
                {unit.row?.map((text, i) => (
                  <Cell key={i}>{text}</Cell>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.map((unit) => (
        <Graphics key={unit.label} unit={unit} />
      ))}
    </div>
  );
}

function Word({ units }: { units: Unit[] }) {
  const blocks: (Unit | Unit[])[] = [];
  for (const unit of units) {
    if (unit.table) {
      const last = blocks.at(-1);
      if (Array.isArray(last) && last[0].table === unit.table) last.push(unit);
      else blocks.push([unit]);
    } else blocks.push(unit);
  }
  return blocks.map((block) =>
    Array.isArray(block) ? (
      <Table key={block[0].label} rows={block} />
    ) : (
      <div className="paragraph" key={block.label}>
        <small>{block.label}</small>
        <div>
          {!!block.text && <p className={block.style}>{block.text}</p>}
          <Graphics unit={block} />
        </div>
      </div>
    ),
  );
}

export function OfficePage({ view }: { view: DocView }) {
  return (
    <div className={'document-paper ' + view.kind}>
      {view.kind === 'pptx' ? (
        view.units.map((unit) => <Slide unit={unit} key={unit.label} />)
      ) : (
        <Word units={view.units} />
      )}
    </div>
  );
}
