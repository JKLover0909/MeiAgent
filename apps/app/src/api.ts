import { useEffect, useRef } from 'react';
import type { RunEvent, FileRef } from './types';

const key = 'meiagent:session';
const session = new URLSearchParams(location.hash.slice(1)).get('session');
if (session) {
  sessionStorage.setItem(key, session);
  history.replaceState(null, '', location.pathname);
}
const secret = sessionStorage.getItem(key) || '';
const headers = { Authorization: 'Bearer ' + secret };
async function post(method: string, data: unknown) {
  const res = await fetch('/api/' + method, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error((await res.json()).message || 'Request failed');
  return res;
}
export async function call<T = unknown>(method: string, data: unknown = {}): Promise<T> {
  return (await post(method, data)).json();
}
export async function download(workspace: string, file: FileRef, name: string) {
  const res = await post('download', { ...file, workspace });
  downloadBlob(await res.blob(), name.split('/').at(-1) || 'file');
}
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export async function asBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function useEvents(enabled: boolean, receive: (event: RunEvent) => void, disconnect: () => void) {
  const callback = useRef(receive);
  callback.current = receive;
  const offline = useRef(disconnect);
  offline.current = disconnect;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function stream() {
      let backoff = 500;
      while (!signal.aborted) {
        try {
          const response = await fetch('/api/events', { headers, signal });
          if (response.status === 401) {
            callback.current({ type: 'locked' });
            return;
          }
          if (!response.ok || !response.body) throw Error('No event stream');
          const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
          let tail = '';
          backoff = 500;
          while (!signal.aborted) {
            const { done, value } = await reader.read();
            if (done) break;
            const parts = (tail + value).split('\n');
            tail = parts.pop() || '';
            for (const line of parts) {
              if (!line || signal.aborted) continue;
              const event: RunEvent = JSON.parse(line);
              callback.current(event);
              if (event.type === 'locked') return;
            }
          }
        } catch {
          if (signal.aborted) return;
        }
        offline.current();
        await new Promise((resolve) => setTimeout(resolve, backoff));
        backoff = Math.min(backoff * 2, 8000);
      }
    }
    void stream();
    return () => controller.abort();
  }, [enabled]);
}
