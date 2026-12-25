import { useState } from 'react';
import { LogOut, RefreshCw } from 'lucide-react';
import { useDesk } from '../desk';
import { useLocale } from '../locale';
import { call } from '../api';
import { Busy, ToolButton } from '../ui';
import type { Fields } from './fields';

type Topic = { id: string; vi?: string; ja?: string };

function TopicPicker({ settings, update }: Pick<Fields, 'settings' | 'update'>) {
  const { t, lang } = useLocale();
  const { summary, refresh } = useDesk();
  const [topics, setTopics] = useState<Topic[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const canList =
    summary.settings.meibookUrl === settings.meibookUrl &&
    summary.settings.meibookAuth === settings.meibookAuth &&
    (settings.meibookAuth === 'direct' || !!settings.meibookAccount);
  const title = t('Chủ đề tài liệu', 'Research topic', '資料のトピック');
  const value = settings.researchTopic;
  async function loadTopics() {
    setBusy(true);
    setProblem('');
    try {
      const data = await call<Topic[]>('bookTopics', { url: settings.meibookUrl });
      setTopics(data);
      if (!data.length)
        setProblem(
          t('Chưa có chủ đề sẵn sàng.', 'No topics available yet.', '利用できるトピックはありません。'),
        );
    } catch (error) {
      setProblem((error as Error).message);
      await refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <label htmlFor="research-topic">{title}</label>
      <div className="compact">
        {topics.length ? (
          <select
            id="research-topic"
            value={value}
            onChange={(e) => update({ researchTopic: e.target.value })}
          >
            {!topics.some((topic) => topic.id === value) && (
              <option value={value} disabled>
                {value || title}
              </option>
            )}
            {topics.map((topic) => (
              <option value={topic.id} key={topic.id}>
                {topic.id === 'all'
                  ? t('Tất cả', 'All', 'すべて')
                  : topic[lang === 'ja' ? 'ja' : 'vi'] || topic.id}
              </option>
            ))}
          </select>
        ) : (
          <input
            id="research-topic"
            maxLength={100}
            value={value}
            onChange={(e) => update({ researchTopic: e.target.value })}
          />
        )}
        {canList && (
          <ToolButton
            label={t('Lấy chủ đề', 'List topics', 'トピックを取得')}
            disabled={busy}
            onClick={loadTopics}
          >
            {busy ? <Busy /> : <RefreshCw />}
          </ToolButton>
        )}
      </div>
      {problem && <small role="alert">{problem}</small>}
    </div>
  );
}

export function Meibook({ settings, changes, update }: Fields) {
  const { t } = useLocale();
  const { refresh, toast } = useDesk();
  const [problem, setProblem] = useState('');
  const [pending, setPending] = useState(false);
  const { meibookAccount, meibookUrl, meibookAuth } = settings;
  const login = changes.meibookLogin ?? { email: '', password: '' };

  async function signOut() {
    setProblem('');
    setPending(true);
    try {
      const result = await call<{ local?: boolean }>('bookLogout');
      await refresh();
      if (result.local)
        toast(
          t(
            'Đã đăng xuất trên máy này. Hãy kiểm tra phiên trên Meibook.',
            'Signed out locally. Check your session on Meibook.',
            'この端末からログアウトしました。Meibook のセッションをご確認ください。',
          ),
        );
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <h3>Meibook</h3>
      <label>
        {t('Địa chỉ API Meibook', 'Meibook API URL', 'Meibook API の URL')}
        <input
          type="url"
          readOnly={!!meibookAccount}
          value={meibookUrl}
          placeholder="https://meibook.example.org"
          onChange={(e) =>
            update({ meibookUrl: e.target.value, meibookLogin: undefined, employeeId: '' })
          }
        />
      </label>
      {meibookUrl && (
        <>
          {meibookAccount ? (
            <div className="spread">
              <strong className="truncate">{meibookAccount}</strong>
              <button className="secondary" disabled={pending} onClick={signOut}>
                {pending ? <Busy /> : <LogOut />}
                {t('Đăng xuất Meibook', 'Sign out of Meibook', 'Meibook からログアウト')}
              </button>
            </div>
          ) : (
            <label>
              {t('Cách truy cập Meibook', 'Meibook access', 'Meibook の認証')}
              <select
                value={meibookAuth}
                onChange={(e) =>
                  update({
                    meibookAuth: e.target.value === 'password' ? 'password' : 'direct',
                    meibookLogin: undefined,
                    employeeId: '',
                  })
                }
              >
                <option value="direct">
                  {t('Khách hoặc mã nhân viên', 'Guest or employee ID', 'ゲストまたは社員番号')}
                </option>
                <option value="password">
                  {t('Email và mật khẩu', 'Email and password', 'メールアドレスとパスワード')}
                </option>
              </select>
            </label>
          )}
          {meibookAuth === 'password' && !meibookAccount && (
            <>
              <div className="fields">
                <label>
                  {t('Email Meibook', 'Meibook email', 'Meibook メールアドレス')}
                  <input
                    type="email"
                    maxLength={254}
                    autoComplete="username"
                    value={login.email}
                    onChange={(e) => update({ meibookLogin: { ...login, email: e.target.value } })}
                  />
                </label>
                <label>
                  {t('Mật khẩu Meibook', 'Meibook password', 'Meibook パスワード')}
                  <input
                    type="password"
                    maxLength={256}
                    autoComplete="current-password"
                    value={login.password}
                    onChange={(e) => update({ meibookLogin: { ...login, password: e.target.value } })}
                  />
                </label>
              </div>
              <small>
                {t(
                  'Phiên đăng nhập kết thúc khi thoát ứng dụng.',
                  'Your session ends when the app closes.',
                  'アプリの終了時にセッションが終了します。',
                )}
              </small>
            </>
          )}
          <div className="fields">
            {meibookAuth === 'direct' && (
              <label>
                {t('Mã nhân viên', 'Employee ID', '社員番号')}
                <input
                  maxLength={32}
                  value={settings.employeeId}
                  placeholder={t(
                    'Để trống để dùng tài khoản khách',
                    'Leave empty for guest access',
                    'ゲストの場合は空欄',
                  )}
                  onChange={(e) => update({ employeeId: e.target.value })}
                />
              </label>
            )}
            <TopicPicker
              key={JSON.stringify([meibookUrl, meibookAuth, meibookAccount])}
              settings={settings}
              update={update}
            />
          </div>
        </>
      )}
      {problem && (
        <div className="error" role="alert">
          {problem}
        </div>
      )}
    </>
  );
}
