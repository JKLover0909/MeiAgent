import { useEffect, useRef, useState } from 'react';
import { asBase64, call } from '../api';
import { useDesk } from '../desk';
import { useLocale } from '../locale';
import type { Attachment, Mode } from '../types';

type Draft = {
  text: string;
  model: string;
  mode: Mode;
  attachments: Attachment[];
  skillId?: string;
};

export function useDraft() {
  const { chat, summary, project, error, send, refresh } = useDesk();
  const { t } = useLocale();
  const { settings, bookModes } = summary;
  const models = settings.baseUrl ? settings.models : [];
  const connections = [
    ...models,
    'local',
    ...(settings.meibookUrl ? bookModes.map((mode) => 'book:' + mode) : []),
  ];
  const { thread } = chat;
  const saved = thread.composer;
  const [draft, render] = useState<Draft>({
    text: thread.draft,
    model: saved?.model || connections[0],
    mode: saved?.mode || 'ask',
    attachments: chat.draftFiles,
    skillId: saved?.skillId,
  });
  const [pending, setPending] = useState(false);
  const active = useRef(false);
  const retry = useRef<{ draft: Draft; id: string } | null>(null);
  const current = useRef(draft);
  const dirty = useRef(false);
  const timer = useRef(0);
  const writes = useRef(Promise.resolve());
  const mounted = useRef(true);
  const skill = project.skills.find((item) => item.id === draft.skillId);
  function flush() {
    clearTimeout(timer.current);
    if (!dirty.current) return writes.current;
    const value = current.current;
    dirty.current = false;
    const changes = {
      draft: value.text,
      composer: {
        model: value.model,
        mode: value.mode,
        attachments: value.attachments.map((item) => item.id),
        skillId: value.skillId,
      },
    };
    writes.current = writes.current
      .catch(() => {})
      .then(async () => {
        try {
          await call('editThread', { id: thread.id, changes });
        } catch (err) {
          dirty.current = true;
          throw err;
        }
      });
    return writes.current;
  }
  function update(changes: Partial<Draft>) {
    current.current = { ...current.current, ...changes };
    dirty.current = true;
    render(current.current);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => flush().catch(error), 420);
  }
  useEffect(() => {
    mounted.current = true;
    function persist() {
      void flush().catch(error);
    }
    window.addEventListener('pagehide', persist);
    return () => {
      mounted.current = false;
      window.removeEventListener('pagehide', persist);
      persist();
    };
  }, []);
  useEffect(() => {
    if (!connections.includes(draft.model))
      update({ model: draft.text || draft.attachments.length ? 'local' : connections[0] });
  }, [settings.models, settings.meibookUrl, settings.baseUrl, draft.model]);

  async function attach(files: File[]) {
    if (!files.length || active.current) return;
    active.current = true;
    setPending(true);
    try {
      if (current.current.attachments.length + files.length > 8)
        throw Error(t('Tối đa 8 tệp', 'Up to 8 files', '最大 8 ファイル'));
      for (const file of files) {
        if (file.size > 24 * 1024 * 1024 || !file.size) throw Error(file.name + ' · 1 B – 24 MB');
        if (!mounted.current) break;
        const base64 = await asBase64(file);
        const item = await call<Attachment>('attach', { thread: thread.id, name: file.name, base64 });
        update({ attachments: [...current.current.attachments, item] });
      }
      await flush();
    } catch (err) {
      error(err);
    } finally {
      active.current = false;
      setPending(false);
    }
  }
  async function detach(id: string) {
    update({ attachments: current.current.attachments.filter((item) => item.id !== id) });
    try {
      await flush();
      if (
        !chat.running &&
        !chat.messages.some((msg) => msg.meta.attachments?.some((file) => file.id === id))
      )
        await call('detach', { thread: thread.id, id });
    } catch (err) {
      error(err);
    }
  }
  async function restore(id: string) {
    if (active.current || current.current.text || current.current.attachments.length) return;
    active.current = true;
    setPending(true);
    try {
      await flush();
      const saved = await call<Draft>('restoreDraft', { thread: thread.id, id });
      if (!mounted.current) return;
      const model = connections.includes(saved.model) ? saved.model : 'local';
      update({ ...saved, model, skillId: saved.skillId });
      await flush();
      await refresh();
    } catch (err) {
      error(err);
    } finally {
      setPending(false);
      active.current = false;
    }
  }
  async function submit(interrupt = false) {
    if (active.current) return;
    const input = current.current;
    if (!input.text.trim()) return;
    setPending(true);
    active.current = true;
    try {
      await flush();
      if (retry.current?.draft !== input) retry.current = { draft: input, id: crypto.randomUUID() };
      await send({
        id: retry.current.id,
        thread: thread.id,
        model: input.model,
        mode: input.mode,
        text: input.text.trim(),
        interrupt,
        skillId: input.skillId,
        attachments: input.attachments.map((file) => file.id),
      });
      retry.current = null;
      if (input === current.current) {
        current.current = { model: input.model, mode: input.mode, text: '', attachments: [] };
        render(current.current);
      }
      void refresh().catch(error);
    } catch (err) {
      error(err);
    } finally {
      setPending(false);
      active.current = false;
    }
  }
  return { draft, models, connections, skill, update, flush, attach, detach, submit, restore, pending };
}
