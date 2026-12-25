import { createContext, useContext } from 'react';
import type { Language, Mode } from './types';
export const Locale = createContext<Language>('vi');
export const translate = (lang: Language) => (vi: string, en: string, ja: string) =>
  ({ vi, en, ja })[lang];
export function useLocale() {
  const lang = useContext(Locale);
  const t = translate(lang);
  const modes: Record<Mode, string> = {
    ask: t('Hỏi trước', 'Ask first', '確認する'),
    auto: t('Tự động', 'Automatic', '自動'),
    read: t('Chỉ đọc', 'Read only', '読み取り専用'),
  };
  return {
    lang,
    t,
    modes,
    cancel: t('Hủy', 'Cancel', 'キャンセル'),
    save: t('Lưu', 'Save', '保存'),
    close: t('Đóng', 'Close', '閉じる'),
    remove: t('Xóa', 'Delete', '削除'),
    rename: t('Đổi tên', 'Rename', '名前を変更'),
    settings: t('Cài đặt', 'Settings', '設定'),
    newChat: t('Cuộc trò chuyện mới', 'New chat', '新しい会話'),
    local: t('Công cụ cục bộ', 'Local tools', 'ローカルツール'),
    search: t('Tìm kiếm', 'Search', '検索'),
    skills: t('Kỹ năng', 'Skills', 'スキル'),
    files: t('Tệp dự án', 'Project files', 'プロジェクトファイル'),
    projects: t('Thư mục làm việc', 'Workspaces', 'ワークスペース'),
    date: (time: number) =>
      new Intl.DateTimeFormat(lang, { dateStyle: 'short', timeStyle: 'short' }).format(time),
  };
}
export function bytes(size: number) {
  if (size < 1024) return size + ' B';
  if (size < 1024 ** 2) return (size / 1024).toFixed(1) + ' KB';
  return (size / 1024 ** 2).toFixed(1) + ' MB';
}
