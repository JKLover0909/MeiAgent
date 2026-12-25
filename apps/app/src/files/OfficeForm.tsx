import { useState } from 'react';
import { useLocale } from '../locale';
import { useDesk } from '../desk';
import { Busy } from '../ui';
import { call } from '../api';
import type { Artifact, DocView } from '../types';

export type Cell = { address: string; value: string };

export function OfficeForm({
  view,
  cell,
  done,
  cancel,
}: {
  view: DocView;
  cell?: Cell;
  done: (file: Artifact) => void;
  cancel: () => void;
}) {
  const { t, save, cancel: cancelText } = useLocale();
  const { project } = useDesk();
  const [find, setFind] = useState(cell?.address || '');
  const [replace, setReplace] = useState(cell?.value || '');
  const [copy, setCopy] = useState(false);
  const [current, setCurrent] = useState(true);
  const [problem, setProblem] = useState('');
  const [working, setWorking] = useState(false);
  const sheet = view.table?.name;
  const slide = view.kind === 'pptx' ? Number(view.units[0]?.label.match(/\d+/)?.[0]) : undefined;
  async function apply() {
    if (working) return;
    setWorking(true);
    setProblem('');
    try {
      let value: string | number | null | { formula: string } = replace;
      if (!replace) value = null;
      else if (/^-?(0|[1-9]\d{0,12})(\.\d+)?$/.test(replace)) value = Number(replace);
      else if (replace.startsWith('=')) value = { formula: replace.slice(1) };
      else if (replace.startsWith("'")) value = replace.slice(1);
      const change = sheet
        ? { sheet, address: find.trim(), value }
        : { find, replace, slide: current ? slide : undefined };
      done(
        await call<Artifact>('changeOffice', {
          workspace: project.workspace.id,
          path: view.path,
          change,
          expected: view.sha256,
          copy,
        }),
      );
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setWorking(false);
    }
  }
  return (
    <form
      className="edit-office"
      onSubmit={(e) => {
        e.preventDefault();
        void apply();
      }}
    >
      <div className="fields">
        <label>
          {sheet
            ? t('Ô', 'Cell', 'セル') + ' · ' + sheet
            : t('Tìm chính xác', 'Exact match', '検索文字列')}
          <input
            required
            autoFocus={!cell}
            value={find}
            onChange={(e) => setFind(e.target.value)}
            maxLength={sheet ? 10 : 5000}
            placeholder={sheet ? 'B2' : ''}
          />
        </label>
        <label>
          {sheet
            ? t('Giá trị hoặc công thức', 'Value or formula', '値または数式')
            : t('Thay tất cả bằng', 'Replace all with', 'すべて置換')}
          <input
            value={replace}
            autoFocus={!!cell}
            maxLength={sheet ? 32767 : 10000}
            onChange={(e) => setReplace(e.target.value)}
            onFocus={(e) => e.target.select()}
          />
        </label>
      </div>
      <div className="prompt-actions">
        {!!slide && (
          <label className="compact">
            <input type="checkbox" checked={current} onChange={(e) => setCurrent(e.target.checked)} />
            {t('Chỉ trang này', 'This slide only', 'このスライドのみ')}
          </label>
        )}
        <label className="compact">
          <input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} />
          {t('Lưu bản sao', 'Save a copy', 'コピーを保存')}
        </label>
        <button type="button" onClick={cancel} className="secondary end">
          {cancelText}
        </button>
        <button disabled={working || !find} className="primary">
          {working ? <Busy /> : save}
        </button>
      </div>
      {problem && (
        <div role="alert" className="error">
          {problem}
        </div>
      )}
    </form>
  );
}
