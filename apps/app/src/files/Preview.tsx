import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CodeXml,
  Download,
  Eye,
  FolderOpen,
  History,
  Pencil,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useLocale, bytes } from '../locale';
import { call, download } from '../api';
import { useDesk } from '../desk';
import { Busy, Dialog, FileGlyph, ToolButton } from '../ui';
import { Content } from './Content';
import { OfficeForm, type Cell } from './OfficeForm';
import type { Artifact, DocView, FileRef, Version } from '../types';

function location(file: FileRef) {
  const label = file.location || '';
  const match = label.match(/^(.+)!(\d+)/);
  const number = match?.[2] || label.match(/^(?:L|Slide |p\. |(?:\w+ )?¶)(\d+)/)?.[1];
  const row = Number(number) || 1;
  return { start: match ? Math.floor((row - 1) / 100) * 100 + 1 : row, sheet: match?.[1] };
}

export function Preview({ file, close }: { file: FileRef; close: () => void }) {
  const { project, summary, confirm, changed } = useDesk();
  const { t, save, cancel, date } = useLocale();
  const workspace = project.workspace.id;
  const [target, setTarget] = useState(file);
  const [view, setView] = useState<DocView>();
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [history, setHistory] = useState(false);
  const [versions, setVersions] = useState<Version[]>([]);
  const [page, setPage] = useState(() => location(file));
  const [selected, setSelected] = useState<Version>();
  const [code, setCode] = useState(false);
  const [actualSize, setActualSize] = useState(false);
  const [editing, setEditing] = useState(false);
  const [content, setContent] = useState('');
  const [cell, setCell] = useState<Cell>();
  const [revision, refresh] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const name = target.path || target.label || view?.path || t('Tệp', 'File', 'ファイル');
  const limit = /\.(?:pdf|pptx)$/i.test(name) ? 1 : 100;
  const original = !!target.path && !target.version && !target.attachmentId;
  const editable = original && !selected;
  const office = /\.(?:docx|pptx|xlsx)$/i.test(name);
  const canEdit =
    editable && (office || (view?.source !== undefined && !/\.(?:cmd|bat|js|ps1)$/i.test(name)));
  const toggleCode =
    !!view?.source && (/\.md$/i.test(name) || ['html', 'scene', 'svg'].includes(view.kind));
  const request = selected ? { version: selected.id } : target;
  useEffect(() => {
    let ignore = false;
    setView(undefined);
    setError('');
    call<DocView>('preview', {
      ...target,
      workspace,
      ...page,
      limit,
      render: true,
      version: selected?.id || target.version,
    })
      .then((next) => {
        if (!ignore) {
          setView(next);
          body.current?.scrollTo(0, 0);
        }
      })
      .catch((err) => {
        if (!ignore) setError(err.message);
      });
    return () => {
      ignore = true;
    };
  }, [target, workspace, limit, page, selected, revision]);
  useEffect(() => {
    if (!history || !original) return;
    let ignore = false;
    call<Version[]>('history', { workspace, path: name })
      .then((items) => {
        if (!ignore) setVersions(items);
      })
      .catch((err) => {
        if (!ignore) setError(err.message);
      });
    return () => {
      ignore = true;
    };
  }, [history, workspace, name, original, revision]);
  function finish(saved: Artifact) {
    if (saved.path !== name) {
      setTarget({ path: saved.path });
      setPage({ start: 1, sheet: undefined });
    }
    setCell(undefined);
    setEditing(false);
    setSelected(undefined);
    setHistory(false);
    changed();
    refresh((n) => n + 1);
  }
  async function saveText() {
    if (working || !view) return;
    setWorking(true);
    try {
      finish(await call<Artifact>('saveText', { workspace, path: name, expected: view.sha256, content }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }
  const restore = t('Khôi phục', 'Restore', '復元');
  const previous = t('Phiên bản trước', 'Version history', '以前のバージョン');
  async function restoreSelected(item: Version) {
    try {
      const live = await call<Artifact>('fileInfo', { workspace, path: name });
      confirm({
        title: restore,
        description: name + ' · ' + date(item.created),
        action: restore,
        confirm: true,
        submit: async () =>
          finish(await call<Artifact>('restore', { workspace, id: item.id, expected: live.sha256 })),
      });
    } catch (err) {
      setError((err as Error).message);
    }
  }
  function leave() {
    if (editing && !office && content !== view?.source) {
      confirm({
        title: t('Bỏ thay đổi chưa lưu?', 'Discard unsaved changes?', '未保存の変更を破棄しますか？'),
        action: t('Bỏ thay đổi', 'Discard', '破棄する'),
        confirm: true,
        submit: async () => close(),
      });
    } else close();
  }
  function edit(value?: Cell) {
    setCell(value);
    setContent(view?.source || '');
    setEditing(true);
  }
  function showVersion(item?: Version) {
    setPage({ start: 1, sheet: undefined });
    setSelected(item);
  }
  return (
    <Dialog title={name} close={leave} wide kind="preview-dialog">
      <div className="preview-head actions">
        <FileGlyph file={name} />
        {view && <small>{bytes(view.size)}</small>}
        {editing && !office ? (
          <>
            <button className="secondary end" disabled={working} onClick={() => setEditing(false)}>
              {cancel}
            </button>
            <button className="primary" disabled={working || content === view?.source} onClick={saveText}>
              {working ? <Busy /> : save}
            </button>
          </>
        ) : (
          !editing && (
            <>
              {view?.sheets && (
                <select
                  aria-label={t('Trang tính', 'Sheet', 'シート')}
                  value={view.table?.name}
                  onChange={(e) => setPage({ start: 1, sheet: e.target.value })}
                >
                  {view.sheets.map((sheet) => (
                    <option key={sheet}>{sheet}</option>
                  ))}
                </select>
              )}
              <span className="end" />
              {selected && (
                <button className="primary" onClick={() => restoreSelected(selected)}>
                  <RotateCcw />
                  {restore}
                </button>
              )}
              {view?.kind === 'image' && (
                <ToolButton
                  label={
                    actualSize
                      ? t('Vừa khung', 'Fit image', '画面に合わせる')
                      : t('Kích thước thật', 'Actual size', '実際のサイズ')
                  }
                  onClick={() => setActualSize(!actualSize)}
                >
                  {actualSize ? <ZoomOut /> : <ZoomIn />}
                </ToolButton>
              )}
              {toggleCode && (
                <ToolButton
                  label={
                    code ? t('Xem trước', 'Preview', 'プレビュー') : t('Mã nguồn', 'Source', 'ソース')
                  }
                  onClick={() => setCode(!code)}
                >
                  {code ? <Eye /> : <CodeXml />}
                </ToolButton>
              )}
              {view && canEdit && (
                <ToolButton label={t('Chỉnh sửa', 'Edit', '編集')} onClick={() => edit()}>
                  <Pencil />
                </ToolButton>
              )}
              {original && (
                <ToolButton
                  label={previous}
                  className={history ? 'active' : ''}
                  onClick={() => {
                    if (selected) showVersion();
                    setHistory(!history);
                  }}
                >
                  <History />
                </ToolButton>
              )}
              {summary.canReveal && editable && (
                <ToolButton
                  label={t('Hiện trên đĩa', 'Show in folder', 'フォルダーに表示')}
                  onClick={() =>
                    call('reveal', { workspace, path: name }).catch((err) => setError(err.message))
                  }
                >
                  <FolderOpen />
                </ToolButton>
              )}
              {!target.bookSource && (
                <ToolButton
                  label={t('Tải về', 'Download', 'ダウンロード')}
                  onClick={() => download(workspace, request, name).catch((err) => setError(err.message))}
                >
                  <Download />
                </ToolButton>
              )}
            </>
          )
        )}
      </div>
      {history && !editing && (
        <div className="version-list">
          <button className={selected ? '' : 'active'} onClick={() => showVersion()}>
            {t('Hiện tại', 'Current', '現在')}
          </button>
          {!versions.length && (
            <small>
              {t('Chưa có phiên bản cũ', 'No earlier versions', '以前のバージョンはありません')}
            </small>
          )}
          {versions.map((item) => (
            <button
              key={item.id}
              className={item.id === selected?.id ? 'active' : ''}
              onClick={() => showVersion(item)}
            >
              {date(item.created)} · {bytes(item.size)}
            </button>
          ))}
        </div>
      )}
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      {editing && view && office && (
        <OfficeForm
          key={cell?.address}
          view={view}
          cell={cell}
          done={finish}
          cancel={() => setEditing(false)}
        />
      )}
      <div className={actualSize ? 'preview-content actual-size' : 'preview-content'} ref={body}>
        {view ? (
          editing && !office ? (
            <textarea
              autoFocus
              spellCheck={false}
              maxLength={1_000_000}
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
          ) : (
            <Content
              view={view}
              code={code}
              location={target.location}
              choose={
                editable && office && !editing ? (address, value) => edit({ address, value }) : undefined
              }
            />
          )
        ) : (
          !error && <Busy />
        )}
      </div>
      {view && !editing && (view.total > limit || page.start > 1) && (
        <footer className="pager actions">
          <ToolButton
            label={t('Trước', 'Previous', '前へ')}
            disabled={page.start <= 1}
            onClick={() => setPage({ ...page, start: Math.max(1, page.start - limit) })}
          >
            <ChevronLeft />
          </ToolButton>
          {page.start}
          {limit > 1 ? '–' + Math.min(view.total, page.start + limit - 1) : ''} / {view.total}
          <ToolButton
            label={t('Tiếp theo', 'Next', '次へ')}
            disabled={page.start + limit > view.total}
            onClick={() => setPage({ ...page, start: page.start + limit })}
          >
            <ChevronRight />
          </ToolButton>
        </footer>
      )}
    </Dialog>
  );
}
