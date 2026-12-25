import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { Busy } from '../ui';
import { MarkdownView } from '../chat/Markdown';
import { useLocale } from '../locale';
import type { DocView } from '../types';

const Scene = lazy(() => import('../scene/Scene'));

function Markup({ text }: { text: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const clean = DOMPurify.sanitize(text, {
      USE_PROFILES: { html: true, svg: true, svgFilters: true },
      FORBID_TAGS: [
        'iframe',
        'object',
        'embed',
        'audio',
        'video',
        'form',
        'meta',
        'base',
        'link',
        'script',
        'foreignObject',
      ],
      FORBID_ATTR: ['href', 'xlink:href', 'target', 'action', 'formaction', 'srcset', 'ping', 'srcdoc'],
      ALLOW_DATA_ATTR: false,
    });
    const policy =
      "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
    const head =
      '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
      policy +
      '"><style>svg,img{max-width:100%}</style>';
    const created = URL.createObjectURL(new Blob([head, clean], { type: 'text/html' }));
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [text]);
  return url ? <iframe title="Preview" sandbox="" referrerPolicy="no-referrer" src={url} /> : <Busy />;
}

export function column(index: number) {
  let result = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    result = String.fromCharCode(65 + ((n - 1) % 26)) + result;
  return result;
}

type Table = NonNullable<DocView['table']>;
function Grid({
  table,
  choose,
  location,
}: {
  table: Table;
  location?: string;
  choose?: (address: string, value: string) => void;
}) {
  const current = useRef<HTMLTableRowElement>(null);
  const anchor = location?.match(/^(.+)!(\d+)/);
  const highlight = anchor && anchor[1] === table.name ? Number(anchor[2]) : 0;
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' });
  }, [table]);
  const width = table.rows.reduce((previous, row) => Math.max(previous, row.length), 0);
  const columns = Array.from({ length: width }, (_, i) => column(i));
  return (
    <div className="grid-scroll">
      <table className="data-grid">
        <thead>
          <tr>
            <th></th>
            {columns.map((label) => (
              <th key={label}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, i) => {
            const n = table.offset + i + 1;
            return (
              <tr
                key={n}
                ref={n === highlight ? current : undefined}
                className={n === 1 ? 'first' : n === highlight ? 'cited' : ''}
              >
                <th>{n}</th>
                {columns.map((label, c) => {
                  const value = String(row[c] ?? '');
                  return (
                    <td key={c} title={value} className={typeof row[c] === 'number' ? 'number' : ''}>
                      {choose ? (
                        <button title={label + n} onClick={() => choose(label + n, value)}>
                          {value}
                        </button>
                      ) : (
                        value
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Content({
  view,
  code,
  choose,
  location,
}: {
  view: DocView;
  code: boolean;
  location?: string;
  choose?: (address: string, value: string) => void;
}) {
  const { t } = useLocale();
  const { kind, units, source } = view;
  if (view.table) return <Grid table={view.table} choose={choose} location={location} />;
  if (source !== undefined && !code) {
    if (kind === 'html' || kind === 'svg') return <Markup text={source} />;
    if (kind === 'scene')
      return (
        <Suspense fallback={<Busy />}>
          <Scene text={source} />
        </Suspense>
      );
    if (/\.md$/i.test(view.path))
      return (
        <div className="document-paper">
          <MarkdownView text={source} />
        </div>
      );
  }
  if (['text', 'html', 'svg', 'scene'].includes(kind))
    return (
      <div className="source-code">
        {units.map((unit) => (
          <div key={unit.label}>
            <small>{unit.label.slice(1)}</small>
            <code>{unit.text}</code>
          </div>
        ))}
      </div>
    );
  if (kind === 'image') return <img className="image-view" alt={view.path} src={units[0]?.image} />;
  if (kind === 'pdf')
    return (
      <div className="pdf-page">
        {units.map((unit) => (
          <div key={unit.label}>
            {unit.image && <img src={unit.image} alt={unit.label} />}
            {unit.text && (
              <details>
                <summary>{t('Văn bản trích xuất', 'Extracted text', '抽出テキスト')}</summary>
                <p>{unit.text}</p>
              </details>
            )}
          </div>
        ))}
      </div>
    );
  return (
    <div className={'document-paper ' + kind}>
      {units.map((unit, i) => (
        <div className="paragraph" key={i}>
          <small>{unit.label}</small>
          <p>{unit.text}</p>
          {unit.notes && (
            <details>
              <summary>{t('Ghi chú', 'Notes', 'ノート')}</summary>
              <p>{unit.notes}</p>
            </details>
          )}
        </div>
      ))}
    </div>
  );
}
