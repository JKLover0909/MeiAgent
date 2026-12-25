import { useEffect, useRef, useState } from 'react';
import type { Conversation, Project, RunEvent, Summary, Thread, Workspace } from './types';
import { call, useEvents } from './api';
import { applyEvent } from './events';

export function useSession(initial: Summary, lock: () => void, alert: (message: string) => void) {
  const [summary, setSummary] = useState(initial);
  const [project, setProject] = useState<Project>();
  const [chat, setChat] = useState<Conversation>();
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [download, setDownload] = useState(0);
  const [available, setAvailable] = useState('');
  const last = useRef<Thread | undefined>(undefined);
  const target = useRef('');
  const navigation = useRef(0);
  const refreshing = useRef(0);
  const pending = useRef<RunEvent[]>([]);
  const online = useRef(false);
  const error = (err: unknown) => alert((err as Error).message);
  const changed = () => setRevision((n) => n + 1);
  const workspace = project?.workspace.id;
  const current = chat?.thread;

  async function refresh() {
    const request = ++refreshing.current;
    const [next, detail] = await Promise.all([
      call<Summary>('bootstrap'),
      workspace ? call<Project>('project', { id: workspace }) : undefined,
    ]);
    if (!next.unlocked) {
      lock();
      return;
    }
    if (request !== refreshing.current) return;
    setSummary(next);
    if (detail) setProject((old) => (old?.workspace.id === detail.workspace.id ? detail : old));
  }

  async function syncChat(id: string) {
    const next = await call<Conversation>('thread', { id });
    if (id !== target.current) return;
    setChat((old) => (old?.thread.id === id && next.cursor >= old.cursor ? next : old));
  }

  async function navigate(id: string, thread?: string) {
    const request = ++navigation.current;
    setLoading(true);
    const previous = target.current;
    try {
      const choice = thread || (await call<Thread>('newThread', { workspace: id, reuse: true })).id;
      if (navigation.current !== request) return;
      pending.current = [];
      target.current = choice;
      const [next, view, info] = await Promise.all([
        call<Conversation>('thread', { id: choice }),
        call<Project>('project', { id }),
        call<Summary>('bootstrap'),
      ]);
      if (navigation.current !== request) return;
      if (next.thread.workspace !== id) throw Error('Wrong workspace');
      if (current && choice !== current.id && info.threads.some((t) => t.id === current.id))
        last.current = current;
      setProject(view);
      setChat(pending.current.reduce(applyEvent, next));
      setSummary(info);
      refreshing.current++;
      sessionStorage.setItem('meiagent:last', choice);
    } catch (err) {
      if (navigation.current === request) {
        target.current = previous;
        error(err);
      }
    } finally {
      if (navigation.current === request) {
        pending.current = [];
        setLoading(false);
      }
    }
  }
  const newChat = () => navigate(workspace || summary.initial);
  function switchProject(item: Workspace) {
    const recent = summary.threads
      .filter((thread) => thread.workspace === item.id && !thread.archived)
      .sort((a, b) => b.updated - a.updated);
    return navigate(item.id, recent[0]?.id);
  }
  function previous() {
    const thread = summary.threads.find((item) => item.id === last.current?.id);
    if (thread) return navigate(thread.workspace, thread.id);
    const other = summary.threads.find(
      (item) => item.workspace === workspace && item.id !== current?.id && !item.archived && item.title,
    );
    if (other) return navigate(other.workspace, other.id);
  }

  useEffect(() => {
    const lastId = sessionStorage.getItem('meiagent:last');
    const previous =
      initial.threads.find((item) => item.id === lastId) ??
      initial.threads.find((item) => item.hasDraft && !item.archived);
    void navigate(previous?.workspace || initial.initial, previous?.id);
    if (initial.canUpdate && initial.settings.autoUpdates) {
      void call<{ version: string; available: boolean }>('checkUpdate')
        .then((result) => {
          if (result.available) setAvailable(result.version);
        })
        .catch(error);
    }
  }, []);

  useEvents(
    true,
    (event) => {
      if (event.type === 'locked') {
        lock();
        return;
      }
      if (event.type === 'ready') {
        online.current = true;
        if (target.current && !loading) void syncChat(target.current).catch(error);
        void refresh().catch(error);
        return;
      }
      if (event.type === 'download') {
        setDownload(event.percent);
        return;
      }
      if (event.type === 'error') alert(event.error.message);
      if (event.type === 'begin' || event.type === 'settled') {
        void refresh().catch(error);
        if (event.type === 'settled') changed();
      }
      if (event.type === 'artifact') changed();
      if (event.thread === target.current) {
        if (loading) pending.current.push(event);
        setChat((old) => (old ? applyEvent(old, event) : old));
      }
    },
    () => {
      online.current = false;
    },
  );

  async function editThread(
    item: Thread,
    changes: Partial<{
      title: string;
      pinned: boolean;
      archived: boolean;
      todos: Conversation['thread']['todos'];
    }>,
  ) {
    const result = await call<Conversation['thread']>('editThread', { id: item.id, changes });
    if (changes.archived && item.id === target.current) {
      await newChat();
      return;
    }
    setChat((view) => (view?.thread.id === item.id ? { ...view, thread: result } : view));
    await refresh();
  }
  async function deleteThread(item: Thread) {
    await call('deleteThread', { id: item.id });
    if (item.id === target.current) await newChat();
    else await refresh();
  }
  async function send(payload: Record<string, unknown>) {
    const { thread } = payload;
    await call('run', payload);
    if (!online.current && typeof thread === 'string') await syncChat(thread);
  }
  const stop = () => call('stop', { thread: current?.id }).catch(error);
  return {
    summary,
    project,
    chat,
    loading,
    revision,
    changed,
    navigate,
    switchProject,
    previous,
    newChat,
    send,
    stop,
    refresh,
    editThread,
    deleteThread,
    error,
    download,
    available,
    lock,
  };
}
