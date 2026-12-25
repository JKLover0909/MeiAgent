import { lazy, Suspense, useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  Check,
  ChevronDown,
  CircleAlert,
  Download,
  FileSearch,
  Globe,
  ListChecks,
  Pencil,
  RotateCw,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import { bytes, useLocale } from '../locale';
import { modelLabel, useDesk } from '../desk';
import { download } from '../api';
import { Busy, CopyButton, FileGlyph, Mark, ToolButton } from '../ui';
import type { Message, Source, Step } from '../types';
import { ApprovalPanel } from './ApprovalPanel';
import { Calculation } from './Report';

const MarkdownView = lazy(async () => ({ default: (await import('./Markdown')).MarkdownView }));

function Steps({ items }: { items: Step[] }) {
  const { t } = useLocale();
  const names: Record<string, string> = {
    ask_user: t('Hỏi thêm', 'Ask a question', '質問する'),
    list_files: t('Xem danh sách tệp', 'List files', 'ファイル一覧'),
    read_file: t('Đọc tệp', 'Read file', 'ファイルを読む'),
    find_files: t('Tìm tệp', 'Find files', 'ファイルを検索'),
    document_search: t('Tìm nội dung', 'Search documents', '資料を検索'),
    spreadsheet_read: t('Đọc bảng tính', 'Read spreadsheet', '表計算を読む'),
    spreadsheet_calculate: t('Tính toán', 'Calculate', '集計'),
    spreadsheet_compare: t('Đối chiếu', 'Compare tables', '照合'),
    spreadsheet_write: t('Tạo bảng tính', 'Create spreadsheet', '表計算を作成'),
    spreadsheet_edit: t('Sửa bảng tính', 'Edit spreadsheet', '表計算を編集'),
    docx_write: t('Soạn văn bản', 'Create document', '文書を作成'),
    docx_edit: t('Sửa văn bản', 'Edit document', '文書を編集'),
    pptx_write: t('Tạo trang chiếu', 'Create slides', 'スライドを作成'),
    pptx_edit: t('Sửa trang chiếu', 'Edit slides', 'スライドを編集'),
    write_text: t('Ghi tệp', 'Write file', '書き込み'),
    edit_text: t('Sửa tệp', 'Edit file', 'ファイルを編集'),
    file_move: t('Di chuyển', 'Move file', '移動'),
    file_trash: t('Bỏ vào thùng rác', 'Move to trash', 'ゴミ箱へ'),
    remember: t('Ghi nhớ', 'Remember', '記憶'),
    todo_list: t('Xem kế hoạch', 'Read plan', '計画を表示'),
    todo_update: t('Cập nhật kế hoạch', 'Update plan', '計画を更新'),
    scene_write: t('Tạo mô hình 3D', 'Build 3D scene', '3D を作成'),
    conversation_search: t('Tra cứu cuộc trò chuyện', 'Search chats', '会話を検索'),
    use_skill: t('Dùng kỹ năng', 'Use skill', 'スキルを使用'),
    create_skill: t('Tạo kỹ năng', 'Create skill', 'スキルを作成'),
    run_command: t('Chạy lệnh', 'Run command', 'コマンドを実行'),
    mcp: 'MCP',
  };
  const active = items.findLast((item) => item.status === 'running');
  return (
    <details className="steps">
      <summary>
        {active ? (
          <>
            <Busy />
            {names[active.name] || active.name}
          </>
        ) : (
          <>
            <Terminal />
            {t('Thao tác', 'Actions', '操作')} · {items.length}
          </>
        )}
        <ChevronDown />
      </summary>
      {items.map(({ name, status, path }, i) => (
        <div className="step compact" key={i} title={name}>
          {status === 'done' ? (
            <Check className="green" />
          ) : status === 'running' ? (
            <Busy />
          ) : (
            <X className="red" />
          )}
          {names[name] || name}
          {path && <code className="truncate">{path.split('/').at(-1)}</code>}
        </div>
      ))}
    </details>
  );
}

function Question({ item }: { item: Message }) {
  const { preview, chat, editor } = useDesk();
  const { t, date } = useLocale();
  return (
    <article className="question">
      {item.meta.attachments?.length !== 0 && (
        <div className="chips">
          {item.meta.attachments?.map((file) => (
            <button
              className="chip"
              key={file.id}
              onClick={() => preview({ label: file.name, attachmentId: file.id, thread: chat.thread.id })}
            >
              <FileGlyph file={file.name} />
              <span className="truncate">{file.name}</span>
            </button>
          ))}
        </div>
      )}
      <div className="bubble" title={date(item.created)}>
        {item.content}
      </div>
      <div className="actions message-actions">
        {!chat.thread.archived && (
          <ToolButton
            label={t('Dùng lại nội dung', 'Reuse prompt', '再利用')}
            onClick={() => editor.current?.insert(item.content)}
          >
            <Pencil />
          </ToolButton>
        )}
        <CopyButton text={item.content} />
      </div>
    </article>
  );
}

function Citation({ item, source, index }: { item: Message; source: Source; index: number }) {
  const { preview, chat } = useDesk();
  const { t } = useLocale();
  if (source.external && !source.bookPage && !source.bookReport) {
    const text = [source.label, source.location].filter(Boolean).join(' ');
    return (
      <span className="source" title={text}>
        <Globe />
        <span className="truncate">{text}</span>
      </span>
    );
  }
  const collection =
    item.meta.model === 'book:work' && source.bookPage ? source.bookPage.toUpperCase() + ' · ' : '';
  const location = source.bookPage ? t('Trang ', 'Page ', 'ページ ') + source.location : source.location;
  const title = [collection + source.label, location].filter(Boolean).join(' · ');
  const thread = chat.thread.id;
  const ref = source.external
    ? { thread, bookSource: { message: item.id, index }, label: title }
    : { ...source, thread };
  return (
    <button className="source" title={title} onClick={() => preview(ref)}>
      <FileSearch />
      <span className="truncate">
        {source.external ? collection + source.label : source.label.split('/').at(-1)}
      </span>
      {location}
    </button>
  );
}

function Answer({ item, question }: { item: Message; question: Message }) {
  const { preview, project, chat, send, editor, error } = useDesk();
  const { t, local, date } = useLocale();
  const { meta } = item;
  const working = meta.status === 'working';
  const streamed = useDeferredValue(item.content);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (working) {
      const timer = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(timer);
    }
  }, [working]);
  async function retry() {
    await editor.current?.flush();
    await send({
      thread: chat.thread.id,
      id: crypto.randomUUID(),
      text: question.content,
      model: meta.model,
      attachments: question.meta.attachments?.map((file) => file.id),
      skillId: question.meta.skill,
      mode: meta.mode === 'auto' ? 'ask' : meta.mode,
    });
  }
  return (
    <article className="answer">
      <div className="answer-head compact">
        <Mark size={23} />
        <strong>MeiAgent</strong>
        <small className="truncate">{modelLabel(meta.model, local)}</small>
        {meta.skill && (
          <small className="skill-label truncate">
            <Sparkles />
            {meta.skill}
          </small>
        )}
        <small className="end" title={date(item.created)}>
          {Math.max(0, Math.round((meta.elapsed ?? now - item.created) / 1000))}s
        </small>
      </div>
      {!!meta.steps?.length && <Steps items={meta.steps} />}
      {meta.clarifications?.map((item, index) => (
        <div key={index} className="clarification">
          <small>{item.question || t('Chỉ dẫn mới', 'New instructions', '新しい指示')}</small>
          {item.text}
        </div>
      ))}
      {meta.notices?.map((notice, index) => (
        <div className="notice" key={index}>
          <CircleAlert />
          {notice}
        </div>
      ))}
      {item.content && (
        <Suspense fallback={<Busy />}>
          <MarkdownView text={working ? streamed : item.content} />
        </Suspense>
      )}
      {working && !chat.approval && (
        <div className="compact progress" role="status">
          <Busy />
          {chat.status || t('Đang xử lý…', 'Working…', '処理中…')}
        </div>
      )}
      {meta.reports?.map((report, i) => (
        <Calculation report={report} key={i} />
      ))}
      {meta.artifacts?.map((file, i) => (
        <div className="artifact option-row" key={i}>
          <button onClick={() => preview({ path: file.path })} title={file.path}>
            <FileGlyph file={file.path} size={27} />
            <span className="truncate">
              <strong>{file.path.split('/').at(-1)}</strong>
              <small>
                {bytes(file.size)} · {t('Xem tệp', 'View file', '開く')}
              </small>
            </span>
          </button>
          <ToolButton
            label={t('Tải về', 'Download', 'ダウンロード')}
            onClick={() => download(project.workspace.id, { path: file.path }, file.path).catch(error)}
          >
            <Download />
          </ToolButton>
        </div>
      ))}
      {!!meta.sources?.length && (
        <div className="citations">
          <span>{t('Nguồn', 'Sources', '出典')}</span>
          {meta.sources.map((source, index) => (
            <Citation key={index} item={item} source={source} index={index} />
          ))}
        </div>
      )}
      {meta.error && (
        <div className="error" role="alert">
          {meta.error.message}
        </div>
      )}
      {['stopped', 'interrupted'].includes(meta.status || '') && (
        <p className="muted">{t('Đã dừng', 'Stopped', '停止しました')}</p>
      )}
      {!working && (
        <div className="actions message-actions">
          {item.content && <CopyButton text={item.content} />}
          {!chat.running && !chat.thread.archived && question && (
            <ToolButton label={t('Thử lại', 'Retry', '再試行')} onClick={() => retry().catch(error)}>
              <RotateCw />
            </ToolButton>
          )}
        </div>
      )}
    </article>
  );
}

function Checklist() {
  const { chat, editThread, error } = useDesk();
  const { t } = useLocale();
  const { todos } = chat.thread;
  if (!todos.length) return null;
  return (
    <details className="checklist">
      <summary>
        <ListChecks />
        {t('Kế hoạch', 'Plan', '計画')} · {todos.filter((i) => i.done).length}/{todos.length}
        <ChevronDown />
      </summary>
      {todos.map(({ text, done }, i) => (
        <label key={i} className="compact">
          <input
            type="checkbox"
            checked={done}
            disabled={!!chat.thread.archived}
            onChange={() =>
              editThread(chat.thread, {
                todos: todos.map((item, j) => (i === j ? { ...item, done: !done } : item)),
              }).catch(error)
            }
          />
          {done ? <s>{text}</s> : text}
        </label>
      ))}
    </details>
  );
}

export function Transcript() {
  const { chat } = useDesk();
  const { t } = useLocale();
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [away, setAway] = useState(false);
  const [limit, setLimit] = useState(60);
  function end() {
    const node = scroller.current;
    if (node) node.scrollTop = node.scrollHeight;
  }
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => {
      if (follow.current) end();
    });
    observer.observe(scroller.current!);
    observer.observe(content.current!);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    follow.current = true;
    end();
  }, [chat.messages.length]);
  const start = Math.max(0, chat.messages.length - limit);
  return (
    <div className="transcript">
      <Checklist />
      <div
        className="scroll-area"
        ref={scroller}
        onScroll={(e) => {
          const node = e.currentTarget;
          follow.current = node.scrollHeight - node.clientHeight - node.scrollTop < 65;
          setAway(!follow.current);
        }}
      >
        <div className="messages" ref={content}>
          {start > 0 && (
            <button className="secondary" onClick={() => setLimit(limit + 60)}>
              {t('Tin trước đó', 'Earlier messages', '以前のメッセージ')}
            </button>
          )}
          {chat.messages
            .slice(start)
            .map((item, i) =>
              item.role === 'user' ? (
                <Question item={item} key={item.id} />
              ) : (
                <Answer key={item.id} item={item} question={chat.messages[i + start - 1]} />
              ),
            )}
          {chat.approval && <ApprovalPanel key={chat.approval.id} request={chat.approval} />}
        </div>
      </div>
      {away && (
        <ToolButton label={t('Đến cuối', 'Scroll down', '下へ')} className="jump" onClick={end}>
          <ArrowDown />
          {chat.approval &&
            (chat.approval.kind === 'question'
              ? t('Trả lời', 'Answer', '回答')
              : t('Chờ duyệt', 'Review', '承認待ち'))}
        </ToolButton>
      )}
    </div>
  );
}
