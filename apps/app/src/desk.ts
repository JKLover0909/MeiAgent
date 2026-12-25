import { createContext, useContext, type ComponentProps, type RefObject } from 'react';
import type { Conversation, FileRef, Project, Skill, Thread } from './types';
import type { InputDialog } from './ui';
import type { useSession } from './session';

export type Tab = 'general' | 'models' | 'memory' | 'access' | 'mcp' | 'feedback' | 'updates';
export type Overlay = 'search' | 'archives' | 'skills' | 'projects' | 'shortcuts' | Tab;
export type Prompt = Omit<ComponentProps<typeof InputDialog>, 'close'>;
export type Editor = {
  insert: (text: string, skill?: Skill) => void;
  useSkill: (skill: Skill) => void;
  attach: (files?: File[]) => void;
  focus: () => void;
  cycle: (all: boolean) => void;
  flush: () => Promise<void>;
};

export const Desk = createContext<
  | (ReturnType<typeof useSession> & {
      project: Project;
      chat: Conversation;
      show: (overlay?: Overlay) => void;
      confirm: (prompt: Prompt) => void;
      preview: (item: FileRef) => void;
      toast: (message: string) => void;
      editor: RefObject<Editor | null>;
      openChat: (item?: Pick<Thread, 'workspace' | 'id'>) => void;
      filesOpen: boolean;
      toggleFiles: () => void;
      sidebar: boolean;
      toggleSidebar: () => void;
    })
  | null
>(null);

export function useDesk() {
  const value = useContext(Desk);
  if (!value) throw Error('Open a workspace first');
  return value;
}

export function modelLabel(id: string, local: string) {
  if (id === 'local') return local;
  if (id.startsWith('book:')) return 'Meibook · ' + id.slice(5).toUpperCase();
  return id;
}
