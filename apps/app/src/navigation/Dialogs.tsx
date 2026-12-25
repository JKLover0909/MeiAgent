import { useEffect, useState } from 'react';
import {
  ArchiveRestore,
  Folder,
  FolderOpen,
  MessageCircle,
  Pencil,
  Search as SearchIcon,
  Trash2,
} from 'lucide-react';
import { call } from '../api';
import { useDesk } from '../desk';
import { Dialog, ToolButton, Busy } from '../ui';
import { useLocale } from '../locale';
import type { Thread, Workspace } from '../types';

type Hit = Pick<Thread, 'id' | 'title' | 'archived'> & { snippet?: string };
export function Search({ archived }: { archived: boolean }) {
  const { show, project, summary, openChat, error, editThread, deleteThread, confirm } = useDesk();
  const { t, search, remove } = useLocale();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Hit[]>([]);
  const [waiting, setWaiting] = useState(false);
  const workspace = project.workspace.id;
  useEffect(() => {
    let stale = false;
    if (!query.trim()) {
      setWaiting(false);
      setItems(
        summary.threads
          .filter((t) => t.workspace === workspace && t.title)
          .sort((a, b) => b.updated - a.updated),
      );
      return;
    }
    setWaiting(true);
    const timer = setTimeout(() => {
      call<Hit[]>('search', { workspace, query })
        .then((results) => {
          if (!stale) setItems(results);
        })
        .catch(error)
        .finally(() => {
          if (!stale) setWaiting(false);
        });
    }, 185);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [workspace, query, summary.threads]);
  const matches = items.filter((item) => archived === !!item.archived);
  return (
    <Dialog
      title={archived ? t('Đã lưu trữ', 'Archive', 'アーカイブ') : search}
      close={() => show()}
      kind="search-dialog"
    >
      <div className="search-input">
        <SearchIcon />
        <input
          autoFocus
          aria-label={search}
          maxLength={300}
          value={query}
          placeholder={t(
            'Tìm theo tiêu đề hoặc tin nhắn…',
            'Search titles and messages…',
            'タイトル、メッセージを検索…',
          )}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && matches[0] && !waiting)
              openChat({ workspace, id: matches[0].id });
          }}
          onChange={(e) => setQuery(e.target.value)}
        />
        {waiting && <Busy />}
      </div>
      <div className="results">
        {!waiting && !matches.length && (
          <p className="muted">{t('Chưa có kết quả', 'No results', '結果がありません')}</p>
        )}
        {matches.map((item) => {
          const thread = summary.threads.find((row) => row.id === item.id);
          return (
            <div className="option-row" key={item.id}>
              <button onClick={() => openChat({ workspace, id: item.id })}>
                <MessageCircle />
                <span className="truncate">
                  {item.title}
                  {item.snippet && <small className="truncate">{item.snippet}</small>}
                </span>
              </button>
              {thread && archived && (
                <>
                  <ToolButton
                    label={t('Khôi phục', 'Restore', '復元')}
                    onClick={() => editThread(thread, { archived: false }).catch(error)}
                  >
                    <ArchiveRestore />
                  </ToolButton>
                  <ToolButton
                    label={remove}
                    onClick={() =>
                      confirm({
                        title: remove,
                        description: item.title,
                        action: remove,
                        confirm: true,
                        submit: () => deleteThread(thread),
                      })
                    }
                  >
                    <Trash2 />
                  </ToolButton>
                </>
              )}
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}

export function Projects() {
  const { project, summary, show, confirm, error, refresh, navigate, switchProject, editor } = useDesk();
  const { projects, remove, rename, t } = useLocale();
  function removeProject(item: Workspace) {
    confirm({
      title: t('Gỡ thư mục làm việc?', 'Remove workspace?', 'ワークスペースを削除しますか？'),
      description:
        item.name +
        ' · ' +
        t(
          'Lịch sử, ghi nhớ và bản sao lưu của thư mục sẽ bị xóa khỏi MeiAgent. Các tệp trên đĩa được giữ lại.',
          'This removes history, notes and backup versions from MeiAgent. The files on disk stay available.',
          '会話、メモ、バックアップを削除します。ディスクのファイルは保持されます。',
        ),
      confirm: true,
      action: remove,
      submit: async () => {
        await call('removeProject', { id: item.id });
        if (item.id === project.workspace.id) await navigate(summary.initial);
        else await refresh();
      },
    });
  }
  async function open(item: Workspace) {
    await editor.current?.flush();
    await switchProject(item);
    show();
  }
  return (
    <Dialog title={projects} close={() => show()}>
      <div className="results">
        {summary.workspaces.map((item) => (
          <div key={item.id} className="option-row">
            <button onClick={() => open(item).catch(error)} title={item.root}>
              <Folder />
              <span className="truncate">
                {item.name}
                <small className="path">{item.root}</small>
              </span>
            </button>
            <ToolButton
              label={rename + ' · ' + item.name}
              onClick={() =>
                confirm({
                  title: t(
                    'Tên hiển thị của thư mục',
                    'Workspace display name',
                    'ワークスペースの表示名',
                  ),
                  initial: item.name,
                  submit: async (name) => {
                    await call('renameProject', { id: item.id, name });
                    await refresh();
                  },
                })
              }
            >
              <Pencil />
            </ToolButton>
            {summary.canReveal && (
              <ToolButton
                label={t('Hiện trên đĩa', 'Show in folder', 'フォルダーを表示')}
                onClick={() => call('reveal', { workspace: item.id }).catch(error)}
              >
                <FolderOpen />
              </ToolButton>
            )}
            {item.id !== summary.initial && (
              <ToolButton label={remove} onClick={() => removeProject(item)}>
                <Trash2 />
              </ToolButton>
            )}
          </div>
        ))}
      </div>
    </Dialog>
  );
}

export function Shortcuts() {
  const { show } = useDesk();
  const { t, newChat, search, settings } = useLocale();
  const actions = [
    [t('Gửi hoặc xếp hàng', 'Send or queue', '送信 / キューへ追加'), 'Enter'],
    [t('Ngắt và gửi ngay', 'Interrupt and send', '中断して送信'), 'Ctrl Enter'],
    [t('Xuống dòng', 'New line', '改行'), 'Shift Enter'],
    [t('Đính kèm tệp', 'Attach files', 'ファイルを添付'), 'Ctrl U'],
    [t('Xem lại tin đã gửi', 'Recall a message', '前のメッセージ'), '↑'],
    [t('Dừng tác vụ và hàng đợi', 'Stop task and queue', '処理とキューを停止'), 'Esc Esc'],
    [newChat, 'Ctrl N'],
    [search, 'Ctrl Shift F'],
    [t('Cuộc trò chuyện trước', 'Previous chat', '前の会話'), 'Ctrl Shift T'],
    [t('Lưu trữ hoặc khôi phục', 'Archive or restore', 'アーカイブ / 復元'), 'Ctrl Shift E'],
    [t('Đổi mô hình AI', 'Change AI model', 'AI モデルを変更'), 'Ctrl Alt /'],
    [t('Kết nối tiếp theo', 'Next connection', '次の接続'), 'Ctrl Shift M'],
    [t('Ẩn hoặc hiện thanh bên', 'Toggle sidebar', 'サイドバー切替'), 'Ctrl B'],
    [settings, 'Ctrl ,'],
  ];
  return (
    <Dialog title={t('Phím tắt', 'Shortcuts', 'ショートカット')} close={() => show()}>
      <div className="shortcut-list">
        {actions.map(([title, keys]) => (
          <div className="spread" key={keys}>
            {title}
            <span>
              {keys.split(' ').map((key, i) => (
                <kbd key={i}>{key}</kbd>
              ))}
            </span>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
