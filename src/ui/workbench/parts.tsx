import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { APPS, type AppId } from './apps';
import { useWb } from './context';

export function AppHeader({ app, title }: { app: AppId; title?: string }) {
  const { open } = useWb();
  const a = APPS.find((x) => x.id === app)!;
  return (
    <div className="wb-hdr">
      <div className="wb-crumb">
        <button type="button" onClick={() => open('home')}>Home</button> / {a.group}
      </div>
      <h1 className="wb-title">
        {title ?? a.title}
        <span className="wb-tc">{a.code}</span>
        <span className="wb-tc sap" title="The matching SAP transaction">SAP: {a.sap}</span>
      </h1>
    </div>
  );
}

export type HelpItem = { key: string; label: string };

type FieldProps = {
  label: string;
  value: string;
  onChange?: (v: string) => void;
  required?: boolean;
  readOnly?: boolean;
  bad?: boolean;
  hint?: string;
  placeholder?: string;
  inputMode?: 'numeric' | 'decimal' | 'text';
  help?: { title: string; items: () => HelpItem[] };
};

/** A form field with an optional value help (the ⋯ button, or F4). */
export function Field({ label, value, onChange, required, readOnly, bad, hint, placeholder, inputMode, help }: FieldProps) {
  const id = useId();
  const [helpOpen, setHelpOpen] = useState(false);
  return (
    <div>
      <label htmlFor={id} className={required ? 'req' : undefined}>{label}</label>
      <div className={`wb-fld${readOnly ? ' ro' : ''}${bad ? ' bad' : ''}`}>
        <input
          id={id}
          value={value}
          readOnly={readOnly}
          placeholder={placeholder}
          inputMode={inputMode}
          aria-invalid={bad || undefined}
          onChange={(e) => onChange?.(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'F4' && help) {
              e.preventDefault();
              setHelpOpen(true);
            }
          }}
        />
        {help && !readOnly && (
          <button type="button" className="vh" aria-label={`Value help for ${label}`} title="Value help (F4)" onClick={() => setHelpOpen(true)}>
            ⋯
          </button>
        )}
      </div>
      {hint && <div className="wb-hint">{hint}</div>}
      {help && helpOpen && (
        <ValueHelp
          title={help.title}
          items={help.items()}
          onClose={() => setHelpOpen(false)}
          onPick={(k) => {
            onChange?.(k);
            setHelpOpen(false);
          }}
        />
      )}
    </div>
  );
}

function ValueHelp({ title, items, onPick, onClose }: { title: string; items: HelpItem[]; onPick: (key: string) => void; onClose: () => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="wb-modal" role="presentation" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="wb-dlg" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        {items.length ? (
          <ul>
            {items.map((it, i) => (
              <li key={it.key}>
                <button ref={i === 0 ? first : undefined} type="button" onClick={() => onPick(it.key)}>
                  <b>{it.key}</b>
                  <span>{it.label}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="wb-empty">No entries found.</p>
        )}
      </div>
    </div>
  );
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="wb-card">
      {title && <h2>{title}</h2>}
      {children}
    </section>
  );
}

export function Bar({ children }: { children: ReactNode }) {
  return <div className="wb-bar">{children}</div>;
}

export function Btn({ primary, negative, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean; negative?: boolean }) {
  return <button type="button" className={`wb-btn${primary ? ' pri' : ''}${negative ? ' neg' : ''}`} {...props} />;
}

export function Pill({ tone, children }: { tone?: 'ok' | 'err' | 'warn'; children: ReactNode }) {
  return <span className={`wb-pill${tone ? ` ${tone}` : ''}`}>{children}</span>;
}

/** A labeled dropdown in the Workbench style. */
export function Select({ label, value, onChange, options, required }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  required?: boolean;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={required ? 'req' : undefined}>{label}</label>
      <div className="wb-fld">
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
    </div>
  );
}
