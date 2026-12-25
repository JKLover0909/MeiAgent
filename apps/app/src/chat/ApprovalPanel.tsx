import { useState } from 'react';
import { Check, MessageCircleQuestion, ShieldQuestion, X } from 'lucide-react';
import { call } from '../api';
import { bytes, useLocale } from '../locale';
import type { Approval, Decision } from '../types';

export function ApprovalPanel({ request }: { request: Approval }) {
  const { t, cancel } = useLocale();
  const [declining, setDeclining] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [revising, setRevising] = useState(false);
  const [reply, setReply] = useState('');
  const question = request.kind === 'question';
  const inputLabel = question
    ? t('Câu trả lời của bạn', 'Your answer', '回答を入力')
    : t('Bạn muốn làm khác đi thế nào?', 'What should change?', '変更する内容を入力');
  const actions: Record<string, string> = {
    question: t('Cần bạn bổ sung', 'Your input is needed', '確認が必要です'),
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
        text: choice === 'revise' || choice === 'answer' ? reply : undefined,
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
        {question ? <MessageCircleQuestion /> : <ShieldQuestion />}
        <strong>{actions[request.kind] || request.kind}</strong>
        {request.size !== undefined && <small className="end">{bytes(request.size)}</small>}
      </div>
      {request.path && (
        <p className="path">
          {request.path}
          {request.destination && ' → ' + request.destination}
        </p>
      )}
      {request.detail &&
        (question ? (
          <p className="question-text">{request.detail}</p>
        ) : (
          <pre tabIndex={0}>{request.detail}</pre>
        ))}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {question || revising ? (
        <form
          className="clarify"
          onSubmit={(e) => {
            e.preventDefault();
            if (reply.trim()) void decide(question ? 'answer' : 'revise');
          }}
        >
          {!!request.options?.length && (
            <div className="reply-options">
              {request.options.map((choice) => (
                <button
                  type="button"
                  key={choice}
                  aria-pressed={reply === choice}
                  onClick={() => setReply(choice)}
                  className="secondary"
                >
                  {choice}
                </button>
              ))}
            </div>
          )}
          <textarea
            autoFocus={revising}
            aria-label={inputLabel}
            placeholder={inputLabel}
            rows={2}
            maxLength={2000}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
          />
          <div className="prompt-actions">
            {question ? (
              <button
                type="button"
                className="secondary"
                disabled={pending}
                onClick={() => decide('deny')}
              >
                {t('Dừng tác vụ', 'Stop task', 'タスクを停止')}
              </button>
            ) : (
              <button
                type="button"
                className="secondary"
                disabled={pending}
                onClick={() => setRevising(false)}
              >
                {cancel}
              </button>
            )}
            <button className="primary" disabled={pending || !reply.trim()}>
              {question
                ? t('Gửi câu trả lời', 'Send answer', '回答を送信')
                : t('Gửi chỉ dẫn mới', 'Send changes', '変更を送信')}
            </button>
          </div>
        </form>
      ) : declining ? (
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
          {request.allowRevision && (
            <button className="secondary" disabled={pending} onClick={() => setRevising(true)}>
              {t('Đổi cách làm', 'Request changes', '変更を依頼')}
            </button>
          )}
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
