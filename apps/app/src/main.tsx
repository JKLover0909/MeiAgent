import '@fontsource-variable/inter';
import './styles/base.css';
import './styles/desk.css';
import './styles/chat.css';
import './styles/panels.css';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { call } from './api';
import { Locale, useLocale } from './locale';
import { Busy, Mark } from './ui';
import { Workbench } from './Workbench';
import type { Summary, Language } from './types';

type Locked = { unlocked: false; version: string };
function Login({ reload }: { reload: () => void }) {
  const { t } = useLocale();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setTimeout(() => setSeconds((previous) => Math.max(previous - 1, 0)), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  async function submit(verify: boolean) {
    setError('');
    setPending(true);
    try {
      if (verify) {
        await call('loginVerify', { code });
        reload();
      } else {
        const result = await call<{ seconds: number }>('loginRequest', { email: email.trim() });
        setCode('');
        setSeconds(result.seconds);
        setSent(true);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <form
      className="auth-card stack"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(sent);
      }}
    >
      <Mark size={48} />
      <h1>{t('Đăng nhập MeiAgent', 'Sign in to MeiAgent', 'MeiAgent にログイン')}</h1>
      {sent ? (
        <>
          <p>{email}</p>
          <label>
            {t('Mã xác nhận trong email', 'Code from your email', 'メール認証コード')}
            <input
              autoFocus
              inputMode="numeric"
              type="text"
              pattern="[0-9]{6}"
              required
              autoComplete="one-time-code"
              value={code}
              maxLength={6}
              onChange={(e) => setCode(e.currentTarget.value.replace(/\D/g, ''))}
            />
          </label>
        </>
      ) : (
        <label>
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus
            autoComplete="email"
          />
        </label>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="primary" disabled={pending || (!sent && seconds > 0)}>
        {pending ? (
          <Busy />
        ) : sent ? (
          t('Đăng nhập', 'Sign in', 'ログイン')
        ) : (
          t('Nhận mã', 'Send code', 'コードを送信')
        )}
        {!sent && seconds > 0 ? ' · ' + seconds + 's' : ''}
      </button>
      {sent && (
        <div className="spread">
          <button type="button" className="link" onClick={() => setSent(false)}>
            {t('Đổi email', 'Change email', 'メールを変更')}
          </button>
          <button
            type="button"
            className="link"
            disabled={!!seconds || pending}
            onClick={() => void submit(false)}
          >
            {t('Gửi lại', 'Resend', '再送')}
            {seconds ? ' · ' + seconds + 's' : ''}
          </button>
        </div>
      )}
    </form>
  );
}

function App() {
  const [session, setSession] = useState<Summary | Locked>();
  const [error, setError] = useState('');
  const [language, setLanguage] = useState<Language>('vi');
  async function load() {
    setError('');
    try {
      setSession(await call<Summary | Locked>('bootstrap'));
    } catch (error) {
      setError((error as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  if (session?.unlocked && 'settings' in session)
    return (
      <Workbench
        initial={session}
        lock={() => {
          setSession(undefined);
          void load();
        }}
      />
    );
  return (
    <Locale.Provider value={language}>
      <div className="auth">
        {error ? (
          <div className="stack">
            <Mark size={44} />
            <p className="error" role="alert">
              {error}
            </p>
            <button className="primary" onClick={load}>
              Thử lại · Retry · 再試行
            </button>
          </div>
        ) : !session ? (
          <Busy />
        ) : (
          <>
            <select
              aria-label="Language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
            >
              <option value="vi">Tiếng Việt</option>
              <option value="en">English</option>
              <option value="ja">日本語</option>
            </select>
            <Login reload={load} />
          </>
        )}
      </div>
    </Locale.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
