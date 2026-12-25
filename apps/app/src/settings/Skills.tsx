import { useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  Files,
  Mail,
  MessagesSquare,
  Newspaper,
  PenLine,
  Plus,
  Presentation,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useDesk } from '../desk';
import { call } from '../api';
import { useLocale } from '../locale';
import { Dialog, ToolButton, Busy } from '../ui';
import type { Skill } from '../types';

const icons: Record<string, typeof BookOpen> = {
  word: FileText,
  sheets: FileSpreadsheet,
  slides: Presentation,
  pdf: FileText,
  report: Newspaper,
  reconcile: Files,
  variance: FileSpreadsheet,
  minutes: MessagesSquare,
  tasks: ClipboardList,
  reference: BookOpen,
  reply: Mail,
  announcement: Newspaper,
  update: ClipboardList,
  article: PenLine,
  draft: PenLine,
  skill: Sparkles,
};

export function Skills() {
  const { show, project, editor, summary, refresh, confirm, chat } = useDesk();
  const { t, lang, skills, search, save, remove } = useLocale();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Skill>();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');
  const workspace = project.workspace.id;
  function open(item?: Skill) {
    setSelected(item);
    setName(item?.names[lang] || '');
    setPrompt(item?.prompt || '');
    setEditing(!item?.builtin);
    setProblem('');
  }
  function back() {
    setSelected(undefined);
    setEditing(false);
    setProblem('');
  }
  async function submit() {
    setPending(true);
    setProblem('');
    try {
      const skill = { id: selected?.builtin ? undefined : selected?.id, name, prompt };
      await call('saveSkill', { workspace, skill });
      await refresh();
      back();
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  const filtered = project.skills.filter((item) =>
    Object.values(item.names).some((label) => label.toLowerCase().includes(query.trim().toLowerCase())),
  );
  const newSkill = t('Tạo kỹ năng', 'Create skill', 'スキルを作成');
  const canSelect = summary.settings.baseUrl && summary.settings.models.length;
  return (
    <Dialog title={skills} close={() => show()} wide kind="skills-dialog">
      {selected || editing ? (
        <form
          className="stack skill-detail"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="compact">
            <ToolButton label={t('Quay lại', 'Back', '戻る')} onClick={back}>
              <ArrowLeft />
            </ToolButton>
            <strong>{selected?.names[lang] || newSkill}</strong>
          </div>
          {editing && (
            <label>
              {t('Tên kỹ năng', 'Name', 'スキル名')}
              <input value={name} maxLength={75} required onChange={(e) => setName(e.target.value)} />
            </label>
          )}
          <label>
            {t('Hướng dẫn cho mô hình', 'Model instructions', 'モデルへの指示')}
            <textarea
              rows={9}
              value={prompt}
              readOnly={!editing}
              onChange={(e) => setPrompt(e.target.value)}
              minLength={3}
              maxLength={12000}
              required
            />
          </label>
          {problem && (
            <p className="error" role="alert">
              {problem}
            </p>
          )}
          <div className="prompt-actions">
            {selected && !selected.builtin && (
              <ToolButton
                label={remove}
                className="danger-text"
                onClick={() =>
                  confirm({
                    title: remove,
                    description: selected.names[lang],
                    confirm: true,
                    action: remove,
                    submit: async () => {
                      await call('deleteSkill', { workspace, id: selected.id });
                      await refresh();
                      back();
                    },
                  })
                }
              >
                <Trash2 />
              </ToolButton>
            )}
            {selected?.builtin && (
              <button
                className="secondary"
                type="button"
                onClick={() => {
                  setSelected(undefined);
                  setEditing(true);
                }}
              >
                {t('Sửa bản sao', 'Edit a copy', '複製して編集')}
              </button>
            )}
            {selected && !chat.thread.archived && (
              <button
                type="button"
                className="secondary"
                disabled={selected.prompt !== prompt || selected.names[lang] !== name}
                onClick={() => {
                  show();
                  editor.current?.useSkill(selected);
                }}
              >
                {canSelect
                  ? t('Dùng kỹ năng', 'Use skill', '使用')
                  : t('Kết nối mô hình AI', 'Connect an AI model', 'モデルに接続')}
                <ArrowUpRight />
              </button>
            )}
            {editing && (
              <button className="primary" disabled={pending}>
                {pending ? <Busy /> : save}
              </button>
            )}
          </div>
        </form>
      ) : (
        <>
          <div className="skill-search compact">
            <div className="search-input">
              <Search />
              <input
                autoFocus
                aria-label={search}
                placeholder={search}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <button className="primary" onClick={() => open()}>
              <Plus />
              {newSkill}
            </button>
          </div>
          <div className="skill-grid">
            {filtered.map((item) => {
              const Icon = icons[item.id] || Sparkles;
              return (
                <button key={item.id} onClick={() => open(item)}>
                  <Icon className={item.builtin ? 'green' : 'purple'} />
                  <span>{item.names[lang]}</span>
                </button>
              );
            })}
            {!filtered.length && (
              <p className="muted">
                {t('Không tìm thấy kỹ năng', 'No matching skills', 'スキルが見つかりません')}
              </p>
            )}
          </div>
        </>
      )}
    </Dialog>
  );
}
