import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import {
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  Command,
  Cpu,
  Eye,
  Paperclip,
  Plus,
  Settings2,
  ShieldCheck,
  Square,
  Terminal,
  X,
  Zap,
} from 'lucide-react';
import { useDesk, modelLabel, type Editor } from '../desk';
import { call } from '../api';
import { bytes, useLocale } from '../locale';
import { Busy, Menu, ToolButton, FileGlyph } from '../ui';
import type { Mode, Skill } from '../types';
import { useDraft } from './useDraft';
import { Greeting, Starters } from './Starters';

function useCommands(attached: boolean) {
  const { t } = useLocale();
  return [
    ['/list', t('Liệt kê tệp', 'List files', 'ファイル一覧')],
    ['/read ', t('Đọc tệp', 'Read file', '読み込み')],
    ['/search ', t('Tìm trong tài liệu', 'Search documents', '資料を検索')],
    [
      attached ? '/sum | Amount | Group' : '/sum data.xlsx | Amount | Group',
      t('Tính tổng', 'Sum a column', '合計'),
    ],
    [
      '/compare plan.xlsx | actual.xlsx | SKU | Amount',
      t('Đối chiếu hai bảng', 'Compare tables', '表の照合'),
    ],
    ['/word report.docx\n', t('Văn bản', 'Word file', '文書')],
    ['/excel data.xlsx\n', t('Bảng tính', 'Spreadsheet', '表計算')],
    ['/slides report.pptx\n', t('Trình chiếu', 'Slides', 'スライド')],
    ['/write notes.md\n', t('Ghi chú', 'Text file', 'テキスト')],
    ['/remember ', t('Ghi nhớ', 'Remember', '記憶')],
    ['/help', t('Trợ giúp', 'Help', 'ヘルプ')],
  ];
}

function Controls({
  draft,
  connections,
  update,
  attach,
  insert,
}: Pick<ReturnType<typeof useDraft>, 'draft' | 'connections' | 'update'> & {
  attach: () => void;
  insert: (text: string) => void;
}) {
  const { t, skills, local, modes } = useLocale();
  const { show, chat, error } = useDesk();
  const { model, mode } = draft;
  const book = model.startsWith('book:');
  const symbols = { auto: Zap, ask: ShieldCheck, read: Eye };
  const Icon = symbols[mode];
  const explanations: Record<Mode, string> = {
    ask: t('Xem trước thay đổi', 'Review changes first', '変更前に確認'),
    read: t('Chỉ tra cứu và phân tích', 'Search and analyze files', '検索と分析のみ'),
    auto: t('Cho phép ghi tài liệu', 'Allow document writes', '文書の書き込みを許可'),
  };
  const commands = useCommands(draft.attachments.length > 0);
  return (
    <>
      <Menu label={t('Thêm', 'Add', '追加')} icon={<Plus />} up align="left" className="plus">
        <button onClick={attach}>
          <Paperclip />
          {t('Đính kèm tệp', 'Attach files', 'ファイルを添付')}
          <kbd className="end">Ctrl U</kbd>
        </button>
        {!book && (
          <button onClick={() => show('skills')}>
            <BookOpen />
            {skills}
          </button>
        )}
        <button onClick={() => show('shortcuts')}>
          <Command />
          {t('Phím tắt', 'Shortcuts', 'ショートカット')}
        </button>
      </Menu>
      {!book && (
        <Menu
          label={t('Lệnh', 'Commands', 'コマンド')}
          className="commands"
          up
          align="left"
          icon={<Terminal />}
        >
          <h4>{local}</h4>
          {commands.map(([cmd, label]) => (
            <button key={cmd} onClick={() => insert(cmd)}>
              <code>{cmd.split(' ')[0]}</code>
              {label}
            </button>
          ))}
        </Menu>
      )}
      {!book && (
        <Menu
          label={t('Quyền', 'Permissions', '権限')}
          className="control mode"
          align="left"
          up
          icon={
            <>
              <Icon />
              <span>{modes[mode]}</span>
              <ChevronDown />
            </>
          }
        >
          {(['ask', 'read', 'auto'] as Mode[]).map((choice) => {
            const Glyph = symbols[choice];
            return (
              <button
                key={choice}
                onClick={() => {
                  update({ mode: choice });
                  if (choice !== 'auto') void call('revoke', { thread: chat.thread.id }).catch(error);
                }}
              >
                <Glyph />
                <span>
                  {modes[choice]}
                  <small>{explanations[choice]}</small>
                </span>
                {mode === choice && <Check className="end" />}
              </button>
            );
          })}
        </Menu>
      )}
      <Menu
        label={t('Mô hình', 'Model', 'モデル')}
        className="control models end"
        up
        icon={
          <>
            <Cpu />
            <span className="truncate">{modelLabel(model, local)}</span>
            <ChevronDown />
          </>
        }
      >
        <h4>{t('Chọn kết nối', 'Choose a connection', '接続を選択')}</h4>
        {connections.map((item) => (
          <button
            key={item}
            onClick={() =>
              update({
                model: item,
                skillId: item === 'local' || item.startsWith('book:') ? undefined : draft.skillId,
              })
            }
          >
            <span className="truncate">{modelLabel(item, local)}</span>
            {item === model && <Check className="end" />}
          </button>
        ))}
        <hr />
        <button onClick={() => show('models')}>
          <Settings2 />
          {t('Cài đặt mô hình', 'Model settings', 'モデル設定')}
        </button>
      </Menu>
    </>
  );
}

export function Composer({ ref, empty }: { ref: Ref<Editor>; empty: boolean }) {
  const { chat, show, preview, stop, error, toast } = useDesk();
  const { t, lang, remove, local } = useLocale();
  const { draft, models, connections, skill, update, flush, attach, detach, submit, restore, pending } =
    useDraft();
  const field = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const recall = useRef(0);
  const text = draft.text;
  const focus = () => field.current?.focus();
  const insert = (value: string, selected?: Skill) => {
    caret.current = value;
    update({ text: value, ...(selected ? { skillId: selected.id } : {}) });
  };
  const choose = () => picker.current?.click();
  const running = chat.running;
  const model = draft.model;
  const canSend = !pending && !!text.trim();
  const [index, select] = useState(0);
  const [hidden, dismiss] = useState(false);
  const commands = useCommands(draft.attachments.length > 0);
  const options =
    !hidden && !model.startsWith('book:') && /^\/[a-z]*$/i.test(text)
      ? commands.filter(
          ([command]) =>
            command.startsWith(text.toLowerCase()) && command.trim().split(' ')[0] !== text.toLowerCase(),
        )
      : [];
  const matched = options[index] || options[0];
  function chooseCommand(value: string) {
    dismiss(true);
    insert(value);
  }
  function send(interrupt = false) {
    if (!canSend) return;
    recall.current = 0;
    void submit(interrupt).then(focus);
  }
  useImperativeHandle(ref, () => ({
    insert,
    focus,
    flush,
    attach: (files) => (files ? void attach(files) : choose()),
    useSkill: (selected) => {
      if (!models.length) {
        show('models');
        return;
      }
      update({ model: models.includes(model) ? model : models[0], skillId: selected.id });
      requestAnimationFrame(focus);
    },
    cycle: (all) => {
      const options = all ? connections : models;
      if (!options.length) {
        show('models');
        return;
      }
      const next = options[(options.indexOf(model) + 1) % options.length];
      update({ model: next, skillId: models.includes(next) ? draft.skillId : undefined });
      toast(modelLabel(next, local));
    },
  }));
  useLayoutEffect(() => {
    const input = field.current!;
    input.style.height = '0';
    input.style.height = input.scrollHeight + 'px';
    if (caret.current === text) {
      input.focus();
      input.setSelectionRange(text.length, text.length);
    }
    caret.current = null;
  }, [draft, empty]);
  const placeholder = running
    ? t('Gửi tiếp để xếp hàng…', 'Send a follow-up to the queue…', '次の依頼をキューに追加…')
    : model === 'local'
      ? t(
          'Tìm trong tài liệu hoặc nhập / để chọn lệnh…',
          'Search documents or type / for commands…',
          '資料を検索するか / でコマンドを選択…',
        )
      : t(
          'Nhập yêu cầu hoặc thả tệp vào đây…',
          'Ask a question or drop files here…',
          '依頼を入力、またはファイルをドロップ…',
        );
  return (
    <div className="composer-wrap">
      {empty && <Greeting />}
      {chat.queue.length > 0 && (
        <div className="queued">
          {chat.queue.map((item, index) => (
            <div className="spread" key={item.id}>
              <span className="truncate" title={item.text}>
                {index === 0 || !!item.review !== !!chat.queue[index - 1].review ? (
                  <small>
                    {item.review ? t('Chưa gửi', 'Unsent', '未送信') : t('Đang đợi', 'Queued', '待機中')}{' '}
                    ·{' '}
                  </small>
                ) : null}
                {item.text}
              </span>
              {item.review && (
                <button
                  className="link end"
                  disabled={pending || running || !!text || !!draft.attachments.length}
                  onClick={() => void restore(item.id).then(focus)}
                >
                  {t('Đưa vào nháp', 'Restore draft', '下書きに戻す')}
                </button>
              )}
              <ToolButton
                label={remove}
                onClick={() => call('dequeue', { thread: chat.thread.id, id: item.id }).catch(error)}
              >
                <X />
              </ToolButton>
            </div>
          ))}
        </div>
      )}
      <div
        className="composer"
        onClick={(event) => {
          if (event.currentTarget === event.target) focus();
        }}
      >
        <input
          type="file"
          multiple
          hidden
          ref={picker}
          onChange={(e) => {
            void attach(Array.from(e.target.files || []));
            e.target.value = '';
          }}
        />
        {(draft.attachments.length > 0 || skill) && (
          <div className="chips">
            {skill && (
              <span className="chip">
                <BookOpen />
                {skill.names[lang]}
                <ToolButton label={remove} onClick={() => update({ skillId: undefined })}>
                  <X />
                </ToolButton>
              </span>
            )}
            {draft.attachments.map((file) => (
              <span key={file.id} className="chip">
                <button
                  className="compact"
                  onClick={() =>
                    preview({ thread: chat.thread.id, attachmentId: file.id, label: file.name })
                  }
                >
                  <FileGlyph file={file.name} />
                  <span className="truncate">{file.name}</span>
                  {file.size && <small>{bytes(file.size)}</small>}
                </button>
                <ToolButton label={remove + ' ' + file.name} onClick={() => detach(file.id)}>
                  <X />
                </ToolButton>
              </span>
            ))}
          </div>
        )}
        {!!options.length && (
          <div className="completion menu-sheet" role="listbox" aria-label={local}>
            {options.map(([cmd, label]) => (
              <button
                key={cmd}
                role="option"
                aria-selected={matched[0] === cmd}
                className={matched[0] === cmd ? 'active' : ''}
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => chooseCommand(cmd)}
              >
                <code>{cmd.split(' ')[0]}</code>
                {label}
              </button>
            ))}
          </div>
        )}
        <textarea
          ref={field}
          autoFocus
          rows={1}
          maxLength={model.startsWith('book:') ? 4000 : 48000}
          aria-label={t('Tin nhắn', 'Message', 'メッセージ')}
          placeholder={placeholder}
          value={text}
          readOnly={pending}
          onChange={(e) => {
            recall.current = 0;
            dismiss(false);
            select(0);
            update({ text: e.target.value });
          }}
          onBlur={() => {
            dismiss(true);
            void flush().catch(error);
          }}
          onPaste={(e) => {
            if (e.clipboardData.files.length) {
              e.preventDefault();
              void attach([...e.clipboardData.files]);
            }
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (options.length) {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                dismiss(true);
                return;
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                chooseCommand(matched[0]);
                return;
              }
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const next = (index + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
                select(next);
                requestAnimationFrame(() =>
                  field.current?.parentElement
                    ?.querySelector('.completion .active')
                    ?.scrollIntoView({ block: 'nearest' }),
                );
                return;
              }
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send(e.ctrlKey || e.metaKey);
            }
            if (e.key === 'ArrowUp' && (!text || recall.current > 0) && !e.shiftKey) {
              const prev = chat.messages.filter((m) => m.role === 'user').reverse()[recall.current];
              if (prev) {
                e.preventDefault();
                recall.current++;
                insert(prev.content);
              }
            }
          }}
        />
        <div className="composer-toolbar actions">
          <Controls
            draft={draft}
            connections={connections}
            update={update}
            attach={choose}
            insert={insert}
          />
          {running && (
            <ToolButton className="stop" label={t('Dừng', 'Stop', '停止')} onClick={stop}>
              <Square fill="currentColor" />
            </ToolButton>
          )}
          {(!running || text || pending) && (
            <ToolButton
              className="send"
              disabled={!canSend}
              onClick={() => send()}
              label={running ? t('Xếp hàng', 'Queue', 'キューに追加') : t('Gửi', 'Send', '送信')}
            >
              {pending ? <Busy /> : <ArrowUp />}
            </ToolButton>
          )}
        </div>
      </div>
      {empty ? (
        <Starters model={model} insert={insert} attach={choose} />
      ) : (
        <small className="composer-footer">
          {chat.approval ? (
            t(
              'Gửi tin mới sẽ từ chối yêu cầu đang chờ.',
              'Sending a new message declines the pending request.',
              '新しい送信で保留中のリクエストを拒否します。',
            )
          ) : running ? (
            t(
              'Enter để xếp hàng · Ctrl + Enter để ngắt và gửi ngay',
              'Enter to queue · Ctrl + Enter to interrupt and send',
              'Enter で予約 · Ctrl + Enter で中断して送信',
            )
          ) : model === 'local' ? (
            <button className="link" onClick={() => show('models')}>
              {t('Kết nối mô hình AI', 'Connect an AI model', 'AI モデルに接続')}
            </button>
          ) : (
            t(
              'Kiểm tra nguồn trước khi sử dụng kết quả.',
              'Check sources before using the results.',
              '使用する前に出典をご確認ください。',
            )
          )}
        </small>
      )}
    </div>
  );
}
