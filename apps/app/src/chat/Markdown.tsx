import { memo, useRef, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Copy, Check } from 'lucide-react';
import { useState } from 'react';
import { useLocale } from '../locale';
import { ToolButton } from '../ui';

function CodeBlock({ children }: { children: ReactNode }) {
  const node = useRef<HTMLPreElement>(null);
  const { t } = useLocale();
  const [copied, change] = useState(false);
  return (
    <div className="code-block">
      <pre ref={node}>{children}</pre>
      <ToolButton
        label={t('Sao chép mã', 'Copy code', 'コードをコピー')}
        onClick={async () => {
          await navigator.clipboard.writeText(node.current?.textContent || '');
          change(true);
          setTimeout(() => change(false), 1900);
        }}
      >
        {copied ? <Check /> : <Copy />}
      </ToolButton>
    </div>
  );
}

export const MarkdownView = memo(function MarkdownView({ text }: { text: string }) {
  return (
    <div className="markdown">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
          table: ({ children }) => (
            <div className="table-scroll">
              <table>{children}</table>
            </div>
          ),
          img: ({ alt }) => <span>{alt}</span>,
          a: ({ href, children }) =>
            href && /^https?:\/\//i.test(href) ? (
              <a href={href} title={href} target="_blank" rel="noreferrer noopener">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
});
