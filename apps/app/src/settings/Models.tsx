import { useState } from 'react';
import { Check, Plus, RefreshCw, X } from 'lucide-react';
import { call } from '../api';
import { useLocale } from '../locale';
import { Busy, ToolButton } from '../ui';
import { Toggle, type Fields } from './fields';

export function Models({ settings, changes, update }: Fields) {
  const { t, remove } = useLocale();
  const { baseUrl, models, authRequired, hasKey, encryptedStorage } = settings;
  const [found, setFound] = useState<string[]>();
  const [problem, setProblem] = useState('');
  const [pending, setPending] = useState(false);
  const [manual, setManual] = useState('');
  const [url, setUrl] = useState(baseUrl);
  async function discover() {
    setProblem('');
    setPending(true);
    setFound(undefined);
    try {
      setUrl(baseUrl);
      const ids = await call<string[]>('models', { baseUrl, apiKey: changes.apiKey });
      setFound([...new Set(ids)].filter((id) => id !== 'local' && !id.startsWith('book:')));
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  function add() {
    if (!manual.trim()) return;
    const names = manual
      .split(',')
      .map((text) => text.trim())
      .filter(Boolean);
    update({ models: [...new Set([...models, ...names])] });
    setManual('');
  }
  const removeKey = changes.apiKey === '' && hasKey;
  return (
    <div className="stack">
      <label>
        {t('Địa chỉ API tương thích OpenAI', 'OpenAI-compatible API URL', 'OpenAI 互換 API の URL')}
        <input
          type="url"
          placeholder="http://localhost:11434/v1"
          spellCheck={false}
          readOnly={authRequired}
          value={baseUrl}
          onChange={(e) => update({ baseUrl: e.target.value, models: [], apiKey: undefined })}
        />
      </label>
      {!authRequired && (
        <label>
          <div className="spread">
            <span>API key</span>
            {hasKey && (
              <button className="link" onClick={() => update({ apiKey: removeKey ? undefined : '' })}>
                {removeKey ? t('Hoàn tác', 'Undo', '元に戻す') : t('Xóa khóa', 'Clear key', 'キーを削除')}
              </button>
            )}
          </div>
          <input
            type="password"
            autoComplete="new-password"
            value={changes.apiKey ?? ''}
            maxLength={8000}
            placeholder={
              removeKey
                ? t('Khóa sẽ bị xóa khi lưu', 'Key will be removed on save', '保存時に削除します')
                : hasKey && changes.baseUrl === undefined
                  ? '••••••••••••'
                  : t('Nếu máy chủ yêu cầu', 'If required', '必要な場合のみ')
            }
            onChange={(e) => update({ apiKey: e.target.value || undefined })}
          />
          <small>
            {encryptedStorage
              ? t(
                  'Mã hóa bằng kho khóa hệ điều hành.',
                  'Encrypted with the system key store.',
                  'システムの鍵ストアで暗号化します。',
                )
              : t(
                  'Khóa nhập ở đây chỉ được giữ đến khi thoát.',
                  'Keys entered here last until the app closes.',
                  '入力したキーは終了まで保持します。',
                )}
          </small>
        </label>
      )}
      <div className="spread">
        <strong>{t('Mô hình đã chọn', 'Selected models', '選択中のモデル')}</strong>
        {!authRequired && (
          <button className="secondary" disabled={!baseUrl || pending} onClick={discover}>
            {pending ? <Busy /> : <RefreshCw />}
            {t('Lấy danh sách', 'List models', '一覧を取得')}
          </button>
        )}
      </div>
      {problem && (
        <div className="error" role="alert">
          {problem}
        </div>
      )}
      {!authRequired && (
        <>
          <div className="compact">
            <input
              aria-label="Model ID"
              placeholder={t('Nhập ID mô hình', 'Enter a model ID', 'モデル ID')}
              maxLength={180}
              value={manual}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  add();
                }
              }}
              onChange={(e) => setManual(e.target.value)}
            />
            <button className="secondary" onClick={add} disabled={!manual.trim() || !baseUrl}>
              <Plus />
              {t('Thêm', 'Add', '追加')}
            </button>
          </div>
          {found && url === baseUrl && (
            <div className="model-list">
              {!found.length && (
                <small>{t('Danh sách trống', 'No models found', 'モデルがありません')}</small>
              )}
              {found.map((id) => (
                <button
                  key={id}
                  onClick={() =>
                    update({
                      models: models.includes(id)
                        ? models.filter((name) => name !== id)
                        : [...models, id],
                    })
                  }
                >
                  <span className="truncate">{id}</span>
                  {models.includes(id) ? <Check className="green" /> : <Plus />}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {!!models.length && (
        <div className="chips">
          {models.map((id) => (
            <span className="chip" key={id}>
              <span className="truncate">{id}</span>
              {!authRequired && (
                <ToolButton
                  label={remove + ' ' + id}
                  onClick={() => update({ models: models.filter((item) => item !== id) })}
                >
                  <X />
                </ToolButton>
              )}
            </span>
          ))}
        </div>
      )}
      <label className="spread">
        {t('Mức suy luận', 'Reasoning effort', '推論の強度')}
        <select value={settings.reasoning} onChange={(e) => update({ reasoning: e.target.value })}>
          {['default', 'none', 'low', 'medium', 'high'].map((id) => (
            <option key={id}>{id}</option>
          ))}
        </select>
      </label>
      <Toggle
        title={t('Gửi ảnh cho mô hình', 'Image input', '画像をモデルに送信')}
        on={settings.sendImages}
        change={(sendImages) => update({ sendImages })}
        hint={t(
          'Bao gồm trang PDF cần đọc bằng thị giác.',
          'Includes scanned PDF pages for vision models.',
          'スキャン PDF の画像も含みます。',
        )}
      />
      <hr />
      <h3>Meibook</h3>
      <label>
        {t('Địa chỉ API Meibook', 'Meibook API URL', 'Meibook API の URL')}
        <input
          type="url"
          value={settings.meibookUrl}
          placeholder="https://meibook.example.org"
          onChange={(e) => update({ meibookUrl: e.target.value })}
        />
      </label>
      {settings.meibookUrl && (
        <div className="fields">
          <label>
            {t('Mã nhân viên', 'Employee ID', '社員番号')}
            <input
              maxLength={32}
              value={settings.employeeId}
              onChange={(e) => update({ employeeId: e.target.value })}
            />
          </label>
          <label>
            {t('Chủ đề tài liệu', 'Research topic ID', '資料のトピック ID')}
            <input
              maxLength={100}
              value={settings.researchTopic}
              onChange={(e) => update({ researchTopic: e.target.value })}
            />
          </label>
        </div>
      )}
    </div>
  );
}
