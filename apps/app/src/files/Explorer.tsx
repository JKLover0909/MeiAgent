import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Download,
  Ellipsis,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  History,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { call, asBase64, download } from '../api';
import { useDesk } from '../desk';
import { useLocale, bytes } from '../locale';
import { Busy, FileGlyph, Menu, ToolButton } from '../ui';
import type { Artifact, Entry, Version } from '../types';

type Results = {
  matches: { path: string; label: string; text: string }[];
  skipped: number;
  visited: number;
  truncated: boolean;
};
const join = (folder: string, file: string) => (folder ? folder + '/' + file : file);

function ItemMenu({ item }: { item: Entry }) {
  const { project, editor, changed, error, confirm, summary } = useDesk();
  const { rename, t } = useLocale();
  const workspace = project.workspace.id;
  const path = item.path;
  const trash = t('Chuyển vào thùng rác', 'Move to trash', 'ゴミ箱に移動');
  async function modify(move: boolean) {
    const { sha256 } = await call<Artifact>('fileInfo', { workspace, path });
    confirm({
      title: move ? rename : trash,
      confirm: !move,
      initial: path,
      description: move ? undefined : path,
      action: move ? rename : trash,
      submit: async (destination) => {
        await call(move ? 'move' : 'trash', { workspace, path, destination, expected: sha256 });
        changed();
      },
    });
  }
  return (
    <Menu label={t('Thao tác với', 'Actions for', '操作') + ' ' + item.name} icon={<Ellipsis />}>
      <button onClick={() => editor.current?.insert('/read ' + path)}>
        <MessageSquarePlus />
        {t('Đọc trong chat', 'Read in chat', '会話で読む')}
      </button>
      <button onClick={() => download(workspace, { path }, path).catch(error)}>
        <Download />
        {t('Tải về', 'Download', 'ダウンロード')}
      </button>
      {summary.canReveal && (
        <button onClick={() => call('reveal', { workspace, path }).catch(error)}>
          <FolderOpen />
          {t('Hiện trên đĩa', 'Show in folder', 'フォルダーに表示')}
        </button>
      )}
      <button onClick={() => modify(true).catch(error)}>
        <Pencil />
        {rename}
      </button>
      <button className="danger-text" onClick={() => modify(false).catch(error)}>
        <Trash2 />
        {trash}
      </button>
    </Menu>
  );
}

export function Explorer() {
  const { project, summary, preview, toggleFiles, error, confirm, changed, revision, toast } = useDesk();
  const { t, files, close, date, search } = useLocale();
  const { id: workspace, name } = project.workspace;
  const input = useRef<HTMLInputElement>(null);
  const [folder, setFolder] = useState('');
  const [items, setItems] = useState<Entry[]>([]);
  const [versions, setVersions] = useState<Version[]>([]);
  const [trash, setTrash] = useState(false);
  const [pending, setPending] = useState(true);
  const [problem, setProblem] = useState('');
  const [query, setQuery] = useState('');
  const [content, setContent] = useState<Results>();
  const trashLabel = t('Thùng rác', 'Trash', 'ゴミ箱');
  useEffect(() => {
    let ignore = false;
    setPending(true);
    setProblem('');
    setQuery('');
    setContent(undefined);
    const request = trash
      ? call<Version[]>('history', { workspace }).then((result) => {
          if (!ignore) setVersions(result);
        })
      : call<Entry[]>('list', { workspace, folder }).then((result) => {
          if (!ignore) setItems(result);
        });
    request
      .catch((err) => {
        if (!ignore) setProblem(err.message);
      })
      .finally(() => {
        if (!ignore) setPending(false);
      });
    return () => {
      ignore = true;
    };
  }, [folder, trash, revision, workspace]);
  async function find() {
    if (!query.trim() || pending) return;
    setPending(true);
    try {
      setContent(await call<Results>('find', { workspace, query: query.trim() }));
    } catch (err) {
      error(err);
    } finally {
      setPending(false);
    }
  }
  async function upload(files: File[]) {
    if (!files.length) return;
    const failed = [];
    setPending(true);
    try {
      for (const file of files) {
        try {
          if (file.size > 24 * 1024 ** 2 || !file.size) throw Error('1 B – 24 MiB');
          await call('upload', {
            workspace,
            path: join(folder, file.name),
            base64: await asBase64(file),
          });
        } catch (err) {
          failed.push(file.name + ' · ' + (err as Error).message);
        }
      }
      if (failed.length) toast(failed.join('\n'));
    } finally {
      setPending(false);
      changed();
    }
  }
  function add(dir: boolean) {
    confirm({
      title: dir
        ? t('Tạo thư mục con', 'New folder', '新しいフォルダー')
        : t('Tạo tệp văn bản', 'New text file', 'テキストファイルを作成'),
      initial: dir ? '' : 'notes.md',
      submit: async (value) => {
        const path = join(folder, value);
        await call(dir ? 'createFolder' : 'saveText', { workspace, path, content: '' });
        changed();
        if (!dir) preview({ path });
      },
    });
  }
  async function restore(item: Version) {
    const saved = await call<Artifact>('restore', { workspace, id: item.id });
    toast(t('Đã khôi phục ', 'Restored ', '復元しました ') + saved.path);
    changed();
  }
  const matches = items.filter((file) =>
    file.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  return (
    <aside className="explorer">
      <header className="spread">
        <strong>{trash ? trashLabel : files}</strong>
        <div className="actions">
          <ToolButton label={t('Làm mới', 'Refresh', '更新')} onClick={changed}>
            <RefreshCw />
          </ToolButton>
          <ToolButton label={close} onClick={toggleFiles}>
            <X />
          </ToolButton>
        </div>
      </header>
      <div className="file-nav">
        <div className="actions">
          {trash || folder ? (
            <ToolButton
              label={t('Quay lại', 'Back', '戻る')}
              onClick={() =>
                trash ? setTrash(false) : setFolder(folder.split('/').slice(0, -1).join('/'))
              }
            >
              <ArrowLeft />
            </ToolButton>
          ) : (
            <FolderOpen />
          )}
          <strong className="truncate" title={project.workspace.root}>
            {trash ? name : join(name, folder).replace(/\/$/, '')}
          </strong>
          {summary.canReveal && (
            <ToolButton
              className="end"
              label={t('Mở vị trí', 'Show folder', 'フォルダーを表示')}
              onClick={() =>
                call('reveal', { workspace, path: folder || undefined, folder: true }).catch(error)
              }
            >
              <FolderOpen />
            </ToolButton>
          )}
        </div>
        {!trash && (
          <>
            <form
              className="search-input"
              onSubmit={(e) => {
                e.preventDefault();
                void find();
              }}
            >
              <Search />
              <input
                maxLength={100}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setContent(undefined);
                }}
                placeholder={t(
                  'Lọc tên · Enter tìm nội dung',
                  'Filter · Enter to search contents',
                  '絞り込み · Enter で本文検索',
                )}
                aria-label={search}
              />
              {query && (
                <ToolButton
                  label={close}
                  onClick={() => {
                    setQuery('');
                    setContent(undefined);
                  }}
                >
                  <X />
                </ToolButton>
              )}
            </form>
            <div className="actions">
              <input
                type="file"
                hidden
                multiple
                ref={input}
                onChange={(e) => {
                  void upload([...(e.target.files || [])]);
                  e.target.value = '';
                }}
              />
              <button
                className="upload compact"
                disabled={pending}
                onClick={() => input.current?.click()}
              >
                <Upload />
                {t('Thêm tệp', 'Upload', '追加')}
              </button>
              <ToolButton
                label={t('Thư mục mới', 'New folder', '新規フォルダー')}
                onClick={() => add(true)}
              >
                <FolderPlus />
              </ToolButton>
              <ToolButton label={t('Tệp mới', 'New file', '新規ファイル')} onClick={() => add(false)}>
                <FilePlus2 />
              </ToolButton>
              <ToolButton className="end" label={trashLabel} onClick={() => setTrash(true)}>
                <Trash2 />
              </ToolButton>
            </div>
          </>
        )}
      </div>
      <div className="file-scroll">
        {pending ? (
          <Busy />
        ) : problem ? (
          <p className="error">{problem}</p>
        ) : trash ? (
          <>
            {!versions.length && (
              <p className="muted">{t('Thùng rác trống', 'Trash is empty', 'ゴミ箱は空です')}</p>
            )}
            {versions.map((item) => (
              <div className="option-row" key={item.id}>
                <button title={item.path} onClick={() => preview({ path: item.path, version: item.id })}>
                  <History />
                  <span className="truncate">
                    {item.path}
                    <small>{date(item.created)}</small>
                  </span>
                </button>
                <ToolButton
                  label={t('Khôi phục', 'Restore', '復元')}
                  onClick={() => restore(item).catch(error)}
                >
                  <RotateCcw />
                </ToolButton>
              </div>
            ))}
          </>
        ) : content ? (
          <>
            <p className="muted">
              {content.matches.length} {t('kết quả', 'matches', '件')} · {content.visited}{' '}
              {t('tệp đã xét', 'files checked', 'ファイル')}
              {!!content.skipped && ' · ' + content.skipped + ' ' + t('bỏ qua', 'skipped', 'スキップ')}
              {content.truncated && ' · …'}
            </p>
            {content.matches.map(({ path, label, text }, i) => (
              <button key={i} className="hit" onClick={() => preview({ path, location: label })}>
                <strong>
                  {path} · {label}
                </strong>
                <small>{text}</small>
              </button>
            ))}
          </>
        ) : (
          <>
            {!matches.length && (
              <p className="muted">
                {query
                  ? t(
                      'Nhấn Enter để tìm trong tệp.',
                      'Press Enter to search file contents.',
                      'Enter で本文を検索。',
                    )
                  : t('Thư mục trống', 'Empty folder', '空のフォルダー')}
              </p>
            )}
            {matches.map((item) => (
              <div key={item.path} className="option-row">
                <button
                  onClick={() => (item.folder ? setFolder(item.path) : preview({ path: item.path }))}
                  title={item.name + ' · ' + date(item.modified)}
                >
                  <FileGlyph file={item.name} folder={item.folder} />
                  <span className="truncate">{item.name}</span>
                  {item.folder ? (
                    <ChevronRight className="end" />
                  ) : (
                    <small className="end">{bytes(item.size)}</small>
                  )}
                </button>
                {!item.folder && <ItemMenu item={item} />}
              </div>
            ))}
          </>
        )}
      </div>
    </aside>
  );
}
