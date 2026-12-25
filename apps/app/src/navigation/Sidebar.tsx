import { useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Ellipsis,
  FolderClosed,
  FolderOpen,
  FolderPlus,
  Keyboard,
  MessageSquarePlus,
  PanelLeft,
  PanelRight,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  ShieldOff,
  SquarePen,
  Trash2,
} from 'lucide-react';
import { useDesk } from '../desk';
import { call, downloadBlob } from '../api';
import { Mark, Menu, ToolButton, Busy } from '../ui';
import { useLocale } from '../locale';
import type { Thread, Workspace } from '../types';

function ThreadMenu({ item }: { item: Thread }) {
  const { editThread, confirm, deleteThread, error } = useDesk();
  const { t, rename, remove, newChat } = useLocale();
  return (
    <Menu
      label={t('Tùy chọn', 'Options', 'オプション') + ' · ' + (item.title || newChat)}
      icon={<Ellipsis />}
    >
      <button
        onClick={() =>
          confirm({ title: rename, initial: item.title, submit: (title) => editThread(item, { title }) })
        }
      >
        <Pencil />
        {rename}
      </button>
      <button onClick={() => editThread(item, { pinned: !item.pinned }).catch(error)}>
        {item.pinned ? (
          <>
            <PinOff />
            {t('Bỏ ghim', 'Unpin', 'ピン留めを解除')}
          </>
        ) : (
          <>
            <Pin />
            {t('Ghim', 'Pin', 'ピン留め')}
          </>
        )}
      </button>
      <button onClick={() => editThread(item, { archived: !item.archived }).catch(error)}>
        {item.archived ? (
          <>
            <ArchiveRestore />
            {t('Khôi phục', 'Restore', '復元')}
          </>
        ) : (
          <>
            <Archive />
            {t('Lưu trữ', 'Archive', 'アーカイブ')}
          </>
        )}
      </button>
      <hr />
      <button
        className="danger-text"
        onClick={() =>
          confirm({
            title: t('Xóa cuộc trò chuyện?', 'Delete conversation?', '会話を削除しますか？'),
            description: item.title || newChat,
            confirm: true,
            action: remove,
            submit: () => deleteThread(item),
          })
        }
      >
        <Trash2 />
        {remove}
      </button>
    </Menu>
  );
}

function ChatList({ items, title }: { items: Thread[]; title: string }) {
  const { chat, summary, openChat } = useDesk();
  const { t } = useLocale();
  const [expanded, setExpanded] = useState(true);
  if (!items.length) return null;
  return (
    <section className="chat-list">
      <button className="section-label" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
        {title}
        {expanded ? <ChevronDown /> : <ChevronRight />}
      </button>
      {expanded &&
        items.map((item) => (
          <div
            key={item.id}
            className={'chat-entry' + (chat.thread.id === item.id ? ' selected' : '')}
            onContextMenu={(e) => {
              e.preventDefault();
              e.currentTarget.querySelector<HTMLButtonElement>('.menu-trigger')?.click();
            }}
          >
            <button className="list-button" title={item.title} onClick={() => openChat(item)}>
              {summary.running.includes(item.id) && <Busy />}
              <span className="truncate">{item.title || t('Bản nháp', 'Draft', '下書き')}</span>
            </button>
            <ThreadMenu item={item} />
          </div>
        ))}
    </section>
  );
}

export function Sidebar() {
  const { t, newChat, settings, search, skills } = useLocale();
  const { toggleSidebar, show, summary, project, openChat, available } = useDesk();
  const items = summary.threads.filter(
    (item) => item.workspace === project.workspace.id && !item.archived && (item.title || item.hasDraft),
  );
  const profile =
    summary.settings.name || summary.settings.account || t('Người dùng', 'Local user', 'ユーザー');
  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <div className="brand">
          <Mark size={29} />
          MeiAgent
        </div>
        <ToolButton label={t('Thu gọn', 'Collapse sidebar', '閉じる')} onClick={toggleSidebar}>
          <PanelLeft />
        </ToolButton>
      </div>
      <nav aria-label="MeiAgent">
        <button className="new-thread" onClick={() => openChat()}>
          <SquarePen />
          {newChat}
          <kbd>Ctrl N</kbd>
        </button>
        <button onClick={() => show('search')}>
          <Search />
          {search}
        </button>
        <button onClick={() => show('skills')}>
          <BookOpen />
          {skills}
        </button>
      </nav>
      <div className="history">
        <ChatList items={items.filter((item) => item.pinned)} title={t('Đã ghim', 'Pinned', '固定')} />
        <ChatList items={items.filter((item) => !item.pinned)} title={t('Gần đây', 'Recent', '最近')} />
        {!items.length && (
          <div className="empty-history">
            <h3 className="section-label">{t('Gần đây', 'Recent', '最近')}</h3>
            <p>
              {t(
                'Các cuộc trò chuyện của bạn sẽ xuất hiện ở đây.',
                'Your conversations will appear here.',
                '会話はここに表示されます。',
              )}
            </p>
          </div>
        )}
      </div>
      <nav className="sidebar-footer">
        {available && (
          <button onClick={() => show('updates')}>
            <Download />
            MeiAgent {available}
          </button>
        )}
        <button onClick={() => show('archives')}>
          <Archive />
          {t('Đã lưu trữ', 'Archived', 'アーカイブ')}
        </button>
        <button onClick={() => show('shortcuts')}>
          <Keyboard />
          {t('Phím tắt', 'Shortcuts', 'ショートカット')}
        </button>
        <button className="profile" aria-label={settings} onClick={() => show('general')}>
          <span className="avatar">{Array.from(profile)[0].toUpperCase()}</span>
          <span className="truncate">{profile}</span>
          <Settings />
        </button>
      </nav>
    </aside>
  );
}

export function WorkspaceMenu() {
  const { project, summary, switchProject, editor, show, error, confirm, navigate } = useDesk();
  const { t, projects } = useLocale();
  async function choose(item: Workspace) {
    await editor.current?.flush();
    await switchProject(item);
  }
  const create = () =>
    confirm({
      title: t('Tạo thư mục làm việc', 'Create workspace', 'ワークスペースを作成'),
      submit: async (name) => {
        await editor.current?.flush();
        const item = await call<Workspace>('addProject', { name });
        await navigate(item.id);
      },
    });
  async function pick() {
    const folder = await call<Workspace | null>('pickFolder');
    if (folder) await choose(folder);
  }
  return (
    <Menu
      className="space-menu"
      label={projects}
      align="left"
      icon={
        <>
          <FolderClosed />
          <span className="truncate">{project.workspace.name}</span>
          <ChevronDown />
        </>
      }
    >
      <h4>{projects}</h4>
      {summary.workspaces.map((item) => (
        <button key={item.id} title={item.root} onClick={() => choose(item).catch(error)}>
          <FolderClosed />
          <span className="truncate">{item.name}</span>
          {project.workspace.id === item.id && <Check className="end" />}
        </button>
      ))}
      <hr />
      {summary.canPick && (
        <button onClick={() => pick().catch(error)}>
          <FolderOpen />
          {t('Mở thư mục…', 'Open folder…', 'フォルダーを開く…')}
        </button>
      )}
      <button onClick={create}>
        <FolderPlus />
        {t('Tạo thư mục…', 'New workspace…', '新規作成…')}
      </button>
      <button onClick={() => show('projects')}>
        <Settings />
        {t('Quản lý thư mục', 'Manage workspaces', '管理')}
      </button>
    </Menu>
  );
}

export function Header() {
  const { sidebar, toggleSidebar, toggleFiles, filesOpen, openChat, chat, toast, error } = useDesk();
  const { t, newChat, files } = useLocale();
  function exportChat() {
    const content = chat.messages
      .map(
        (message) =>
          '## ' +
          (message.role === 'user' ? t('Bạn', 'You', 'あなた') : 'MeiAgent') +
          '\n\n' +
          message.content +
          '\n\n' +
          (message.meta.sources || []).map((s) => '- ' + s.label + ' ' + s.location).join('\n'),
      )
      .join('\n\n');
    downloadBlob(
      new Blob(['# ' + chat.thread.title + '\n\n' + content], { type: 'text/markdown' }),
      'MeiAgent-' + chat.thread.id.slice(0, 8) + '.md',
    );
  }
  return (
    <header className="top-bar">
      {!sidebar && (
        <>
          <ToolButton label={t('Mở thanh bên', 'Open sidebar', 'メニュー')} onClick={toggleSidebar}>
            <PanelLeft />
          </ToolButton>
          <ToolButton label={newChat} onClick={() => openChat()}>
            <Plus />
          </ToolButton>
        </>
      )}
      <WorkspaceMenu />
      {chat.thread.title && (
        <>
          <span className="divider">/</span>
          <span className="current-title truncate" title={chat.thread.title}>
            {chat.thread.title}
          </span>
        </>
      )}
      <div className="actions end">
        {chat.messages.length > 0 && (
          <Menu label={t('Cuộc trò chuyện', 'Conversation', '会話')} icon={<Ellipsis />}>
            <button onClick={exportChat}>
              <Download />
              {t('Tải Markdown', 'Export Markdown', 'Markdown を保存')}
            </button>
            <button
              onClick={() =>
                call('revoke', { thread: chat.thread.id })
                  .then(() => toast(t('Đã thu hồi quyền', 'Permissions revoked', '権限を取り消しました')))
                  .catch(error)
              }
            >
              <ShieldOff />
              {t('Thu hồi quyền', 'Revoke permissions', '権限を取り消す')}
            </button>
            <button onClick={() => openChat()}>
              <MessageSquarePlus />
              {newChat}
            </button>
          </Menu>
        )}
        <ToolButton
          className={'file-toggle ' + (filesOpen ? 'active' : '')}
          label={files}
          aria-pressed={filesOpen}
          onClick={toggleFiles}
        >
          <PanelRight />
          <span>{files}</span>
        </ToolButton>
      </div>
    </header>
  );
}
