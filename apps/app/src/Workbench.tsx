import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowUpFromLine, X } from 'lucide-react';
import { Desk, type Editor, type Overlay, type Prompt } from './desk';
import { Locale, translate } from './locale';
import { useSession } from './session';
import { InputDialog, Busy, ToolButton } from './ui';
import { Sidebar, Header } from './navigation/Sidebar';
import { Search, Projects, Shortcuts } from './navigation/Dialogs';
import { SettingsDialog } from './settings/Settings';
import { Skills } from './settings/Skills';
import { Composer } from './chat/Composer';
import { Transcript } from './chat/Transcript';
import { Explorer } from './files/Explorer';
import type { Summary, FileRef, Thread } from './types';

const Preview = lazy(async () => ({ default: (await import('./files/Preview')).Preview }));

function useNarrow() {
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 820px)').matches);
  useEffect(() => {
    const media = matchMedia('(max-width: 820px)');
    function update() {
      setNarrow(media.matches);
    }
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return narrow;
}

export function Workbench({ initial, lock }: { initial: Summary; lock: () => void }) {
  const [message, setMessage] = useState('');
  const timeout = useRef<number>(0);
  function toast(text: string) {
    clearTimeout(timeout.current);
    setMessage(text);
    timeout.current = window.setTimeout(() => setMessage(''), 4600);
  }
  const session = useSession(initial, lock, toast);
  const { summary, project, chat, loading } = session;
  const settings = summary.settings;
  const editor = useRef<Editor>(null);
  const [overlay, show] = useState<Overlay>();
  const [prompt, confirm] = useState<Prompt>();
  const [file, preview] = useState<FileRef>();
  const [filesOpen, setFilesOpen] = useState(false);
  const narrow = useNarrow();
  const [sidebar, setSidebar] = useState(!narrow);
  useEffect(() => {
    setSidebar(!narrow);
    setFilesOpen(false);
  }, [narrow]);
  useEffect(() => {
    document.documentElement.lang = settings.language;
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.style.setProperty('--reading', settings.fontSize + 'px');
  }, [settings]);
  useEffect(() => {
    if (narrow && overlay) setSidebar(false);
  }, [narrow, overlay]);
  async function openChat(item?: Pick<Thread, 'workspace' | 'id'>) {
    if (loading) return;
    show(undefined);
    if (narrow) {
      setSidebar(false);
      setFilesOpen(false);
    }
    try {
      await editor.current?.flush();
      if (item && item.id === chat?.thread.id) {
        editor.current?.focus();
        return;
      }
      if (item) await session.navigate(item.workspace, item.id);
      else await session.newChat();
      requestAnimationFrame(() => editor.current?.focus());
    } catch (err) {
      session.error(err);
    }
  }
  const toggleFiles = () => {
    setFilesOpen(!filesOpen);
    if (narrow) setSidebar(false);
  };
  const toggleSidebar = () => {
    setSidebar(!sidebar);
    if (narrow) setFilesOpen(false);
  };
  const [dragging, setDragging] = useState(false);
  const previousEscape = useRef(0);
  const t = translate(settings.language);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.isComposing || overlay || prompt || file || !chat || loading || e.defaultPrevented) return;
      const key = e.key.toLowerCase();
      const control = e.ctrlKey || e.metaKey;
      if (control && e.shiftKey && key === 'f') show('search');
      else if (control && e.shiftKey && key === 't')
        void editor.current
          ?.flush()
          .then(() => session.previous())
          .catch(session.error);
      else if (control && e.shiftKey && key === 'e')
        void session.editThread(chat.thread, { archived: !chat.thread.archived }).catch(session.error);
      else if (control && key === 'n') void openChat();
      else if (control && e.shiftKey && key === 'm') editor.current?.cycle(true);
      else if (control && e.altKey && e.code === 'Slash') editor.current?.cycle(false);
      else if (control && key === 'u') editor.current?.attach();
      else if (control && key === ',') show('general');
      else if (control && key === 'b') toggleSidebar();
      else if (key === 'escape') {
        if (narrow && (filesOpen || sidebar)) {
          setFilesOpen(false);
          setSidebar(false);
        } else if (chat.running) {
          if (Date.now() - previousEscape.current < 3000) {
            void session.stop();
            previousEscape.current = 0;
            setMessage('');
          } else {
            previousEscape.current = Date.now();
            toast(t('Nhấn Esc lần nữa để dừng', 'Press Esc again to stop', 'もう一度 Esc で停止'));
          }
        }
      } else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  if (!project || !chat)
    return (
      <div className="auth">
        {loading ? (
          <Busy />
        ) : (
          <div className="stack">
            <p role="alert">{message}</p>
            <button className="primary" onClick={session.newChat}>
              {t('Mở thư mục mặc định', 'Open default workspace', '既定のフォルダーを開く')}
            </button>
          </div>
        )}
      </div>
    );
  const empty = !chat.messages.length;
  return (
    <Locale.Provider value={settings.language}>
      <Desk.Provider
        value={{
          ...session,
          chat,
          project,
          editor,
          toast,
          show,
          confirm,
          preview,
          openChat,
          filesOpen,
          toggleFiles,
          sidebar,
          toggleSidebar,
        }}
      >
        <div
          className={'workbench' + (loading ? ' loading' : '')}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
              if (!file && !overlay && !prompt && !chat.thread.archived) setDragging(true);
            }
          }}
          onDragLeave={(e) => {
            if (!e.relatedTarget) setDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!file && !overlay && !prompt && !chat.thread.archived)
              editor.current?.attach([...e.dataTransfer.files]);
          }}
        >
          {(sidebar || filesOpen) && narrow && (
            <button
              className="scrim"
              aria-label={t('Đóng bảng', 'Close panel', '閉じる')}
              onClick={() => {
                setSidebar(false);
                setFilesOpen(false);
              }}
            />
          )}
          {sidebar && <Sidebar />}
          <main>
            <Header />
            <div className={'conversation' + (empty ? ' welcome' : '')} key={chat.thread.id}>
              {!empty && <Transcript />}
              {chat.thread.archived ? (
                <div className="archived prompt-actions">
                  <button
                    className="secondary"
                    onClick={() =>
                      session.editThread(chat.thread, { archived: false }).catch(session.error)
                    }
                  >
                    {t('Khôi phục cuộc trò chuyện', 'Restore chat', '会話を復元')}
                  </button>
                </div>
              ) : (
                <Composer ref={editor} empty={empty} />
              )}
            </div>
          </main>
          {filesOpen && <Explorer key={project.workspace.id} />}
          {dragging && (
            <div className="drop-zone">
              <ArrowUpFromLine />
              {t('Thả tệp để đính kèm', 'Drop to attach files', 'ここにドロップ')}
            </div>
          )}
          {loading && <div className="loading-line" />}
        </div>
        {overlay === 'search' || overlay === 'archives' ? (
          <Search archived={overlay === 'archives'} />
        ) : overlay === 'projects' ? (
          <Projects />
        ) : overlay === 'skills' ? (
          <Skills />
        ) : overlay === 'shortcuts' ? (
          <Shortcuts />
        ) : (
          overlay && <SettingsDialog tab={overlay} />
        )}
        {file && (
          <Suspense fallback={<div className="loading-line" />}>
            <Preview file={file} close={() => preview(undefined)} />
          </Suspense>
        )}
        {prompt && <InputDialog {...prompt} close={() => confirm(undefined)} />}
        {message && (
          <aside className="toast" role="status">
            {message}
            <ToolButton label={t('Đóng', 'Close', '閉じる')} onClick={() => setMessage('')}>
              <X />
            </ToolButton>
          </aside>
        )}
      </Desk.Provider>
    </Locale.Provider>
  );
}
