import { useState } from 'react';
import { Plug, Plus, Trash2 } from 'lucide-react';
import { useDesk } from '../desk';
import { useLocale } from '../locale';
import { call } from '../api';
import { ToolButton } from '../ui';
import { Toggle, type Fields } from './fields';
import type { Connector } from '../types';

export function Memory({ settings, update }: Fields) {
  const { t, remove } = useLocale();
  const { project, refresh } = useDesk();
  const [value, setValue] = useState('');
  const [problem, setProblem] = useState('');
  const [working, setWorking] = useState(false);
  const workspace = project.workspace.id;
  async function change(id?: string) {
    setWorking(true);
    setProblem('');
    try {
      if (id) await call('forget', { workspace, id });
      else {
        await call('saveNote', { workspace, content: value });
        setValue('');
      }
      await refresh();
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setWorking(false);
    }
  }
  return (
    <div className="stack">
      <Toggle
        title={t('Dùng ghi nhớ khi trò chuyện', 'Use project memories', 'メモを利用する')}
        on={settings.memory}
        change={(memory) => update({ memory })}
        hint={t(
          'Mô hình nhận tối đa 30 ghi nhớ gần nhất của thư mục hiện tại.',
          'The model gets up to 30 recent notes from the active workspace.',
          'このフォルダーの最新30件までをモデルに渡します。',
        )}
      />
      <label>
        {project.workspace.name}
        <textarea
          rows={3}
          maxLength={800}
          placeholder={t('Thêm quy ước làm việc…', 'Add a preference…', 'ルールを追加…')}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <button className="secondary end" disabled={!value.trim() || working} onClick={() => change()}>
        <Plus />
        {t('Ghi nhớ', 'Remember', '記憶する')}
      </button>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      {project.notes.map((note) => (
        <div className="spread note" key={note.id}>
          <p>{note.content}</p>
          <ToolButton label={remove} disabled={working} onClick={() => change(note.id)}>
            <Trash2 />
          </ToolButton>
        </div>
      ))}
    </div>
  );
}

type MCPTool = { name: string; description: string };

export function Connections({ settings, update }: Fields) {
  const { t, remove } = useLocale();
  const { summary, project, refresh, confirm } = useDesk();
  const workspace = project.workspace.id;
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Connector['kind']>('http');
  const [target, setTarget] = useState('');
  const [args, setArgs] = useState('');
  const [found, setFound] = useState<Record<string, MCPTool[]>>({});
  const [problem, setProblem] = useState('');
  const [working, setWorking] = useState(false);
  async function register() {
    setWorking(true);
    try {
      setProblem('');
      const server = {
        name,
        kind,
        target,
        args:
          kind === 'stdio'
            ? args
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean)
            : [],
      };
      await call('registerServer', { workspace, server });
      setName('');
      setTarget('');
      setArgs('');
      await refresh();
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setWorking(false);
    }
  }
  const discover = t('Xem công cụ', 'Discover tools', 'ツールを表示');
  function review(item: Connector, action: 'connect' | 'remove') {
    confirm({
      title: action === 'connect' ? discover : remove,
      description: [item.name, item.target, ...item.args].join('\n'),
      confirm: true,
      action: action === 'connect' ? discover : remove,
      submit: async () => {
        if (action === 'connect') {
          const tools = await call<MCPTool[]>('discover', { workspace, id: item.id });
          setFound((prev) => ({ ...prev, [item.id]: tools }));
        } else {
          await call('removeServer', { workspace, id: item.id });
          await refresh();
        }
      },
    });
  }
  return (
    <div className="stack">
      <Toggle
        title={t('Cho phép kết nối MCP', 'Enable MCP connections', 'MCP を有効化')}
        on={settings.mcp}
        change={(mcp) => update({ mcp })}
        hint={t(
          'Mỗi lần chạy công cụ đều cần bạn duyệt.',
          'Review each tool invocation before it runs.',
          '各ツールの実行前に確認します。',
        )}
      />
      <strong>{project.workspace.name}</strong>
      {project.servers.map((item) => (
        <div key={item.id} className="connection">
          <div className="spread">
            <span>
              {item.name}
              <small className="path">{item.target}</small>
            </span>
            <ToolButton
              label={discover}
              disabled={!summary.settings.mcp || !settings.mcp}
              onClick={() => review(item, 'connect')}
            >
              <Plug />
            </ToolButton>
            <ToolButton label={remove} onClick={() => review(item, 'remove')}>
              <Trash2 />
            </ToolButton>
          </div>
          {found[item.id]?.map((tool) => (
            <p className="path" key={tool.name}>
              <strong>{tool.name}</strong>
              <small>{tool.description}</small>
            </p>
          ))}
          {found[item.id]?.length === 0 && (
            <small>{t('Chưa có công cụ', 'No tools', 'ツールなし')}</small>
          )}
        </div>
      ))}
      <div className="fields">
        <label>
          {t('Tên kết nối', 'Connection name', '接続名')}
          <input value={name} maxLength={70} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {t('Giao thức', 'Transport', '通信方式')}
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as Connector['kind']);
              setTarget('');
            }}
          >
            <option value="http">Streamable HTTP</option>
            <option value="stdio">stdio</option>
          </select>
        </label>
      </div>
      <label>
        {kind === 'http'
          ? 'URL'
          : t(
              'Đường dẫn tuyệt đối đến chương trình',
              'Absolute path to executable',
              '実行ファイルの絶対パス',
            )}
        <input maxLength={512} value={target} onChange={(e) => setTarget(e.target.value)} />
      </label>
      {kind === 'stdio' && (
        <label>
          {t('Mỗi tham số một dòng', 'One argument per line', '引数は1行に1つ')}
          <textarea rows={3} value={args} onChange={(e) => setArgs(e.target.value)} />
        </label>
      )}
      <button
        className="secondary end"
        onClick={register}
        disabled={!name.trim() || !target.trim() || working}
      >
        <Plus />
        {t('Thêm máy chủ', 'Add server', 'サーバーを追加')}
      </button>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
