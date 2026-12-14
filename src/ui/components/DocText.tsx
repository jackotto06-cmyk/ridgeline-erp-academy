// Document numbers (PO-4490, INV-8801, SO-2001...) are set in mono everywhere,
// so they read like the paperwork they stand for.

import type { ReactNode } from 'react';

const DOC_ID = /\b(?:PR|PO|SHP|GR|INV|SO|DLV|BIL|CLM|MVT)-\d+\b/g;

export function Doc({ children }: { children: ReactNode }) {
  return <span className="font-mono text-[0.92em]">{children}</span>;
}

/** Splits plain text and sets every document number in it in mono. */
export function docText(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(DOC_ID)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(<Doc key={m.index}>{m[0]}</Doc>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
