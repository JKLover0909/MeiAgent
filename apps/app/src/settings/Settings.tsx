import { useState } from 'react';
import {
  ArrowUpCircle,
  Brain,
  Cpu,
  Download,
  LogOut,
  MessageSquare,
  Plug,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';
import { useDesk, type Tab } from '../desk';
import { useLocale, bytes } from '../locale';
import { call } from '../api';
import type { Language, Theme, Update } from '../types';
import { Dialog, Busy } from '../ui';
import { Toggle, type Fields, type Changes } from './fields';
import { Models } from './Models';
import { Memory, Connections } from './ProjectTools';

function General({ settings, update }: Fields) {
  const { t } = useLocale();
  const { lock, confirm } = useDesk();
  const logout = t('Đăng xuất', 'Sign out', 'ログアウト');
  return (
    <div className="stack">
      {settings.account && (
        <div className="spread">
          <strong>{settings.account}</strong>
          <button
            className="secondary"
            onClick={() =>
              confirm({
                title: logout,
                description: t(
                  'Đăng xuất sẽ dừng các tác vụ đang chạy.',
                  'Signing out stops active tasks.',
                  '実行中のタスクが停止します。',
                ),
                action: logout,
                confirm: true,
                submit: async () => {
                  await call('logout');
                  lock();
                },
              })
            }
          >
            <LogOut />
            {logout}
          </button>
        </div>
      )}
      <label>
        {t('Tên hiển thị', 'Display name', '表示名')}
        <input maxLength={80} value={settings.name} onChange={(e) => update({ name: e.target.value })} />
      </label>
      <div className="fields">
        <label>
          {t('Ngôn ngữ', 'Language', '言語')}
          <select
            value={settings.language}
            onChange={(e) => update({ language: e.target.value as Language })}
          >
            <option value="vi">Tiếng Việt</option>
            <option value="en">English</option>
            <option value="ja">日本語</option>
          </select>
        </label>
        <label>
          {t('Giao diện', 'Theme', 'テーマ')}
          <select value={settings.theme} onChange={(e) => update({ theme: e.target.value as Theme })}>
            <option value="system">{t('Hệ thống', 'System', 'システム')}</option>
            <option value="light">{t('Sáng', 'Light', 'ライト')}</option>
            <option value="dark">{t('Tối', 'Dark', 'ダーク')}</option>
          </select>
        </label>
      </div>
      <label>
        {t('Cỡ chữ trong chat', 'Chat text size', 'チャットの文字サイズ')} · {settings.fontSize}px
        <input
          type="range"
          min={13}
          max={21}
          value={settings.fontSize}
          onChange={(e) => update({ fontSize: Number(e.target.value) })}
        />
      </label>
      <label>
        {t('Hướng dẫn cho trợ lý', 'Instructions for the assistant', 'アシスタントへの指示')}
        <textarea
          rows={5}
          value={settings.instructions}
          onChange={(e) => update({ instructions: e.target.value })}
          maxLength={5000}
          placeholder={t(
            'Ví dụ, trả lời bằng bảng khi so sánh số liệu.',
            'For example, use tables for comparisons.',
            '例：比較は表にしてください。',
          )}
        />
      </label>
      <Toggle
        title={t('Thông báo khi hoàn thành', 'Desktop notifications', '完了通知')}
        hint={t(
          'Trên ứng dụng máy tính khi cửa sổ ở nền.',
          'In the desktop app when the window is in the background.',
          'デスクトップアプリがバックグラウンドの場合。',
        )}
        on={settings.notify}
        change={(notify) => update({ notify })}
      />
    </div>
  );
}

function Access({ settings, update }: Fields) {
  const { t } = useLocale();
  const { summary, project, chat } = useDesk();
  const [cleared, setCleared] = useState(false);
  return (
    <div className="stack">
      <label>
        {t('Thư mục hiện tại', 'Current workspace', '現在のフォルダー')}
        <small className="path">{project.workspace.root}</small>
      </label>
      <p>
        {t(
          'Chọn quyền ngay dưới ô soạn tin. Tệp được đọc trong phạm vi thư mục làm việc và tệp đính kèm.',
          'Choose a permission mode in the composer. File tools read the workspace and attachments.',
          '入力欄で権限を選べます。ファイルツールはフォルダー内の資料と添付ファイルを読みます。',
        )}
      </p>
      <button
        className="secondary"
        disabled={cleared}
        onClick={async () => {
          await call('revoke', { thread: chat.thread.id });
          setCleared(true);
        }}
      >
        {cleared
          ? t('Đã thu hồi', 'Revoked', '取り消しました')
          : t('Thu hồi quyền của cuộc trò chuyện', 'Revoke chat permissions', '会話の権限を取り消す')}
      </button>
      <hr />
      <Toggle
        title={t('Cho phép đề xuất lệnh', 'Allow command requests', 'コマンドの提案を許可')}
        on={settings.commands && summary.commands.length > 0}
        disabled={!summary.commands.length}
        change={(commands) => update({ commands })}
        hint={
          summary.commands.length
            ? t(
                'Lệnh cần được duyệt và chạy với quyền của tài khoản hệ điều hành.',
                'Commands need approval and run as your OS account.',
                '承認後に OS の権限で実行します。',
              )
            : t(
                'Cấu hình MEIAGENT_COMMANDS trước khi khởi động.',
                'Set MEIAGENT_COMMANDS before startup.',
                '起動前に MEIAGENT_COMMANDS を設定します。',
              )
        }
      />
      {summary.commands.map((path) => (
        <code className="path" key={path}>
          {path}
        </code>
      ))}
    </div>
  );
}

function Feedback({ settings, update }: Fields) {
  const { t } = useLocale();
  const { summary, refresh } = useDesk();
  const [content, change] = useState('');
  const [result, setResult] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const service = summary.settings.feedbackUrl;
  async function submit() {
    setPending(true);
    setError('');
    try {
      const { delivered } = await call<{ delivered: number }>('feedback', { content: content.trim() });
      change('');
      setResult(
        delivered
          ? t('Đã gửi', 'Delivered', '送信済み') + ' · ' + delivered
          : t('Đã lưu trong máy', 'Stored on device', '端末に保存しました'),
      );
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="stack">
      <label>
        {t('Máy chủ nhận góp ý', 'Feedback endpoint', 'フィードバック送信先')}
        <input
          type="url"
          value={settings.feedbackUrl}
          onChange={(e) => update({ feedbackUrl: e.target.value })}
        />
      </label>
      <label>
        {t('Góp ý', 'Feedback', 'フィードバック')}
        <textarea rows={7} maxLength={6000} value={content} onChange={(e) => change(e.target.value)} />
      </label>
      <small>
        {t('Đã lưu trên máy', 'On this device', '端末に保存済み')} · {summary.pendingFeedback}
      </small>
      {settings.feedbackUrl !== service && (
        <p>
          {t(
            'Lưu địa chỉ trước khi gửi.',
            'Save the address before sending.',
            '送信前にアドレスを保存してください。',
          )}
        </p>
      )}
      <button
        className="secondary end"
        onClick={submit}
        disabled={
          pending ||
          settings.feedbackUrl !== service ||
          (!content.trim() && (!service || !summary.pendingFeedback))
        }
      >
        {pending ? <Busy /> : <Send />}
        {service
          ? t('Gửi toàn bộ góp ý đã lưu', 'Send all saved feedback', '保存済みの内容を送信')
          : t('Lưu tại máy', 'Save locally', '端末に保存')}
      </button>
      {result && <p role="status">{result}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function Updates({ settings, update }: Fields) {
  const { summary, download } = useDesk();
  const { t } = useLocale();
  const [available, setAvailable] = useState<Update>();
  const [operation, setOperation] = useState('');
  const [problem, setProblem] = useState('');
  async function run(op: string) {
    setOperation(op);
    setProblem('');
    try {
      setAvailable(await call<Update>(op));
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setOperation('');
    }
  }
  return (
    <div className="stack">
      <h3>MeiAgent {summary.version}</h3>
      {summary.canUpdate ? (
        <>
          <Toggle
            title={t('Kiểm tra khi mở ứng dụng', 'Check on startup', '起動時に確認')}
            on={settings.autoUpdates}
            change={(autoUpdates) => update({ autoUpdates })}
          />
          <button className="secondary" disabled={!!operation} onClick={() => run('checkUpdate')}>
            {operation === 'checkUpdate' ? <Busy /> : <ArrowUpCircle />}
            {t('Kiểm tra cập nhật', 'Check for updates', '更新を確認')}
          </button>
          {available &&
            (available.file ? (
              <code className="path">{available.file}</code>
            ) : available.available ? (
              <button className="primary" disabled={!!operation} onClick={() => run('downloadUpdate')}>
                <Download />
                MeiAgent {available.version} · {bytes(available.size!)}
              </button>
            ) : (
              <p>{t('Đã là bản mới nhất', 'Up to date', '最新です')}</p>
            ))}
          {operation === 'downloadUpdate' && <progress value={download} max={100} />}
          {problem && (
            <p className="error" role="alert">
              {problem}
            </p>
          )}
        </>
      ) : (
        <p>
          {t(
            'Chưa cấu hình nguồn cập nhật có chữ ký.',
            'A signed update feed has yet to be configured.',
            '署名付きの更新元が未設定です。',
          )}
        </p>
      )}
    </div>
  );
}

const panels = {
  general: General,
  models: Models,
  memory: Memory,
  access: Access,
  mcp: Connections,
  updates: Updates,
  feedback: Feedback,
};
export function SettingsDialog({ tab }: { tab: Tab }) {
  const { summary, show, refresh, editor } = useDesk();
  const { t, settings: label, save, cancel } = useLocale();
  const [changes, setChanges] = useState<Changes>({});
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');
  const tabs: [Tab, string, LucideIcon][] = [
    ['general', t('Chung', 'General', '一般'), SlidersHorizontal],
    ['models', t('Mô hình', 'Models', 'モデル'), Cpu],
    ['memory', t('Ghi nhớ', 'Memory', 'メモ'), Brain],
    ['access', t('Quyền', 'Permissions', '権限'), ShieldCheck],
    ['mcp', 'MCP', Plug],
    ['feedback', t('Góp ý', 'Feedback', 'フィードバック'), MessageSquare],
    ['updates', t('Cập nhật', 'Updates', '更新'), ArrowUpCircle],
  ];
  const Current = panels[tab];
  const settings = { ...summary.settings, ...changes };
  async function persist() {
    setPending(true);
    setProblem('');
    try {
      await call('preferences', { changes });
      await refresh();
      if (changes.models?.length && !summary.settings.models.length)
        requestAnimationFrame(() => editor.current?.cycle(false));
      show();
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog title={label} close={() => show()} wide kind="settings-dialog">
      <div className="settings-layout">
        <nav>
          {tabs.map(([id, title, Icon]) => (
            <button
              key={id}
              aria-pressed={id === tab}
              className={id === tab ? 'active' : ''}
              onClick={() => show(id)}
            >
              <Icon />
              {title}
            </button>
          ))}
        </nav>
        <div className="settings-contents" key={tab}>
          <Current
            settings={settings}
            changes={changes}
            update={(value) => setChanges((old) => ({ ...old, ...value }))}
          />
        </div>
      </div>
      <footer className="settings-footer">
        {problem && (
          <span className="error" role="alert">
            {problem}
          </span>
        )}
        <button className="secondary end" onClick={() => show()}>
          {cancel}
        </button>
        <button className="primary" disabled={pending || !Object.keys(changes).length} onClick={persist}>
          {pending ? (
            <Busy />
          ) : changes.meibookLogin ? (
            t('Lưu và đăng nhập', 'Save and sign in', '保存してログイン')
          ) : (
            save
          )}
        </button>
      </footer>
    </Dialog>
  );
}
