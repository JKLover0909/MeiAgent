import type { ReactNode } from 'react';
import type { Settings } from '../types';
export type Changes = Partial<
  Omit<Settings, 'account' | 'meibookAccount' | 'encryptedStorage' | 'hasKey' | 'authRequired'>
> & { apiKey?: string; meibookLogin?: { email: string; password: string } };
export type Fields = { settings: Settings; changes: Changes; update: (value: Changes) => void };

export function Toggle({
  title,
  hint,
  on,
  disabled,
  change,
}: {
  title: string;
  hint?: ReactNode;
  on: boolean;
  disabled?: boolean;
  change: (on: boolean) => void;
}) {
  return (
    <label className="toggle spread">
      <span>
        {title}
        {hint && <small>{hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={on}
        disabled={disabled}
        onChange={(e) => change(e.target.checked)}
      />
    </label>
  );
}
