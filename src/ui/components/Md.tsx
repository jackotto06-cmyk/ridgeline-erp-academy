// A tiny Markdown renderer for lesson text: paragraphs, **bold**, *italic*,
// bullet and numbered lists. It builds React elements, never raw HTML.

import type { ReactNode } from 'react';
import { docText } from './DocText';

function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(...docText(text.slice(last, m.index)));
    const token = m[0];
    parts.push(
      token.startsWith('**') ? (
        <strong key={key++} className="font-medium text-ink">{token.slice(2, -2)}</strong>
      ) : (
        <span key={key++} className="font-medium text-ink">{token.slice(1, -1)}</span>
      ),
    );
    last = m.index + token.length;
  }
  if (last < text.length) parts.push(...docText(text.slice(last)));
  return parts;
}

export function Md({ text, className = '' }: { text: string; className?: string }) {
  const blocks = text.split(/\n\s*\n/);
  return (
    <div className={`space-y-3 leading-relaxed ${className}`}>
      {blocks.map((block, i) => {
        const lines = block.split('\n').filter((l) => l.trim());
        if (lines.every((l) => /^\s*-\s+/.test(l))) {
          return (
            <ul key={i} className="list-disc space-y-1 pl-6">
              {lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*-\s+/, ''))}</li>)}
            </ul>
          );
        }
        if (lines.every((l) => /^\s*\d+\.\s+/.test(l))) {
          return (
            <ol key={i} className="list-decimal space-y-1 pl-6">
              {lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*\d+\.\s+/, ''))}</li>)}
            </ol>
          );
        }
        return <p key={i}>{inline(lines.join(' '))}</p>;
      })}
    </div>
  );
}
