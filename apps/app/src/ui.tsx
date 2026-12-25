import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type ButtonHTMLAttributes,
} from 'react';
import {
  File,
  FileText,
  FileSpreadsheet,
  FileCode2,
  Image,
  Presentation,
  Box,
  Folder,
  X,
  Check,
  Copy,
  LoaderCircle,
  ChevronRight,
} from 'lucide-react';
import { useLocale } from './locale';

export function ToolButton({
  label,
  children,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      className={'icon-button ' + className}
      aria-label={label}
      title={label}
      {...rest}
    >
      {children}
    </button>
  );
}
export function Mark({ size = 30 }: { size?: number }) {
  return <img src="/icon.png" className="brand-mark" alt="" width={size} height={size} />;
}
export function Dialog({
  title,
  children,
  close,
  wide = false,
  kind = '',
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
  kind?: string;
}) {
  const { close: closeLabel } = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={`dialog ${wide ? 'wide' : ''} ${kind}`}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section className="dialog-body">
        <div className="dialog-head">
          <h2>{title}</h2>
          <ToolButton label={closeLabel} onClick={close}>
            <X />
          </ToolButton>
        </div>
        {children}
      </section>
    </dialog>
  );
}
export function Busy() {
  return <LoaderCircle size={17} className="spin" aria-label="Loading" />;
}

export function FileGlyph({
  file,
  folder,
  size = 18,
}: {
  file: string;
  folder?: boolean;
  size?: number;
}) {
  if (folder) return <Folder size={size} className="folder-icon" />;
  const ext = file.split('.').at(-1)?.toLowerCase() || '';
  if (['xls', 'xlsx', 'csv', 'tsv'].includes(ext))
    return <FileSpreadsheet size={size} className="green" />;
  if (['pptx', 'ppt'].includes(ext)) return <Presentation size={size} className="orange" />;
  if (['doc', 'docx', 'txt', 'md'].includes(ext)) return <FileText size={size} className="blue" />;
  if (ext === 'pdf') return <FileText size={size} className="red" />;
  if (['png', 'gif', 'jpg', 'webp', 'jpeg', 'svg'].includes(ext))
    return <Image size={size} className="purple" />;
  if (file.endsWith('.scene.json')) return <Box size={size} className="orange" />;
  if (['css', 'html', 'py', 'ts', 'tsx', 'json', 'js', 'go', 'mjs', 'sh'].includes(ext))
    return <FileCode2 size={size} className="purple" />;
  return <File size={size} />;
}
export function CopyButton({ text }: { text: string }) {
  const { t } = useLocale();
  const [copied, setCopied] = useState(false);
  return (
    <ToolButton
      label={copied ? t('Đã sao chép', 'Copied', 'コピーしました') : t('Sao chép', 'Copy', 'コピー')}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check className="green" /> : <Copy />}
    </ToolButton>
  );
}
export function InputDialog({
  title,
  initial = '',
  submit,
  close,
  description,
  confirm,
  action,
}: {
  title: string;
  initial?: string;
  submit: (value: string) => Promise<void>;
  close: () => void;
  description?: string;
  confirm?: boolean;
  action?: string;
}) {
  const { cancel, save } = useLocale();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  return (
    <Dialog title={title} close={close}>
      <form
        className="dialog-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (pending) return;
          setPending(true);
          setError('');
          try {
            await submit(value.trim());
            close();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setPending(false);
          }
        }}
      >
        {description && <p>{description}</p>}
        {!confirm && (
          <input
            autoFocus
            required
            aria-label={title}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onFocus={(e) => e.target.select()}
          />
        )}
        {error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}
        <footer>
          <button className="secondary" type="button" onClick={close}>
            {cancel}
          </button>
          <button
            type="submit"
            className={'primary ' + (confirm ? 'danger' : '')}
            disabled={pending || (!confirm && !value.trim())}
          >
            {pending ? <Busy /> : action || save}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

export function Menu({
  label,
  icon,
  children,
  align = 'right',
  up = false,
  className = '',
}: {
  label: string;
  icon: ReactNode;
  children: ReactNode;
  align?: 'left' | 'right';
  up?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    function position() {
      const rect = ref.current!.getBoundingClientRect();
      const item = popup.current!;
      const left = align === 'left' ? rect.left : rect.right - item.offsetWidth;
      const above = up
        ? rect.top >= item.offsetHeight + 12
        : window.innerHeight - rect.bottom < item.offsetHeight + 12 && rect.top > window.innerHeight / 2;
      const top = above ? rect.top - item.offsetHeight - 6 : rect.bottom + 6;
      item.style.left = Math.max(8, Math.min(left, window.innerWidth - item.offsetWidth - 8)) + 'px';
      item.style.top = Math.max(8, Math.min(top, window.innerHeight - item.offsetHeight - 8)) + 'px';
    }
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open, up, align]);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);
  return (
    <div ref={ref} className={'menu ' + className}>
      <button
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="menu-trigger"
      >
        {icon}
      </button>
      {open && (
        <div
          ref={popup}
          className="menu-sheet"
          onClick={(event) => {
            if ((event.target as Element).closest('button')) setOpen(false);
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
export function Row({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button className="row" onClick={onClick}>
      {children}
      <ChevronRight size={16} />
    </button>
  );
}
