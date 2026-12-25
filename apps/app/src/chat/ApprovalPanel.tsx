import { useState } from 'react';
import { Check, ShieldQuestion, X } from 'lucide-react';
import { call } from '../api';
import { bytes, useLocale } from '../locale';
import type { Approval, Decision } from '../types';

export function ApprovalPanel({ request }: { request: Approval }) {
  const { t, cancel } = useLocale();
  const [declining, setDeclining] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const actions: Record<string, string> = {
    create: t('Tạo tệp', 'Create file', 'ファイルの作成'),
    edit: t('Cập nhật tệp', 'Update file', 'ファイルの更新'),
    move: t('Di chuyển tệp', 'Move file', 'ファイルの移動'),
    trash: t('Chuyển vào thùng rác', 'Move to trash', 'ゴミ箱に移動'),
    command: t('Chạy lệnh trên máy', 'Run a local command', 'コマンドの実行'),
    memory: t('Ghi nhớ trong dự án', 'Save a project memory', 'プロジェクトに記憶'),
    skill: t('Lưu kỹ năng cho dự án', 'Save a project skill', 'プロジェクトにスキルを保存'),
    connect: t('Kết nối máy chủ MCP', 'Connect to MCP server', 'MCP に接続'),
    mcp: t('Gọi công cụ MCP', 'Use MCP tool', 'MCP ツールの使用'),
  };
  async function decide(choice: Decision) {
    if (pending) return;
    setPending(true);
    try {
      await call('decide', {
        id: request.id,
        thread: request.thread,
        choice,
        reason: choice === 'deny' ? reason : '',
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="approval" aria-live="polite">
      <div className="compact">
        <ShieldQuestion />
        <strong>{actions[request.kind] || request.kind}</strong>
        {request.size !== undefined && <small className="end">{bytes(request.size)}</small>}
      </div>
      {request.path && (
        <p className="path">
          {request.path}
          {request.destination && ' → ' + request.destination}
        </p>
      )}
      {request.detail && <pre tabIndex={0}>{request.detail}</pre>}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {declining ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void decide('deny');
          }}
        >
          <input
            autoFocus
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('Lý do từ chối (tùy chọn)', 'Reason (optional)', '理由（任意）')}
          />
          <div className="prompt-actions">
            <button type="button" className="secondary" onClick={() => setDeclining(false)}>
              {cancel}
            </button>
            <button className="danger primary" disabled={pending}>
              {t('Từ chối', 'Decline', '拒否')}
            </button>
          </div>
        </form>
      ) : (
        <div className="prompt-actions">
          <button className="secondary" disabled={pending} onClick={() => setDeclining(true)}>
            <X />
            {t('Từ chối', 'Decline', '拒否')}
          </button>
          {request.allowCopy && (
            <button className="secondary" disabled={pending} onClick={() => decide('copy')}>
              {t('Lưu bản sao', 'Save a copy', 'コピーを保存')}
            </button>
          )}
          {request.remember && (
            <button className="secondary" disabled={pending} onClick={() => decide('thread')}>
              {t('Cho phép trong chat này', 'Allow for this chat', 'この会話では許可')}
            </button>
          )}
          <button className="primary" disabled={pending} onClick={() => decide('allow')}>
            <Check />
            {t('Cho phép một lần', 'Allow once', '今回のみ許可')}
          </button>
        </div>
      )}
    </section>
  );
}
