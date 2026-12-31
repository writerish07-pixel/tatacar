import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { apiFull, type AuthUser, type Meta } from './api';

// ───────────── Shared state ─────────────
export const UserContext = createContext<AuthUser>(null as unknown as AuthUser);
export const useUser = () => useContext(UserContext);
/** Counts up whenever the server says something changed, so open screens refresh. */
export const LiveContext = createContext(0);

export const go = (to: string) => { window.location.hash = to; };

export function useLoad<T>(path: string | null) {
  const live = useContext(LiveContext);
  const [state, setState] = useState<{ path: string | null; data: T | null; meta: Meta; error: string }>({ path: null, data: null, meta: {}, error: '' });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!path) return;
    let stale = false;
    apiFull<T>(path)
      .then(({ data, meta }) => { if (!stale) setState({ path, data, meta, error: '' }); })
      .catch((e: Error) => { if (!stale) setState((s) => ({ path, data: s.path === path ? s.data : null, meta: s.meta, error: e.message })); });
    return () => { stale = true; };
  }, [path, live, turn]);
  const reload = useCallback(() => setTurn((t) => t + 1), []);
  const fresh = state.path === path;
  return { data: fresh ? state.data : null, meta: state.meta, error: fresh ? state.error : '', reload };
}

/** Runs one action at a time and shows what went wrong. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const run = async (fn: () => Promise<unknown>): Promise<boolean> => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}

// ───────────── Formatting ─────────────
export const inr = (n: number | string | null | undefined) => `₹${Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(Number(n ?? 0)) ? 0 : 2, maximumFractionDigits: 2 })}`;
/** Variants in the price list often start with the model already: Safari Pure, not Safari Safari Pure. */
export const carName = (c: { model: string; variant: string }): string => (c.variant.toLowerCase().startsWith(c.model.toLowerCase().split(' ')[0]) ? c.variant : `${c.model} ${c.variant}`);

const ONES = ' One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen'.split(' ');
const TENS = '  Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety'.split(' ');
function spell(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`;
  for (const [size, name] of [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']] as const) {
    if (n >= size) return `${spell(Math.floor(n / size))} ${name} ${spell(n % size)}`;
  }
  return '';
}
/** Rupees Twelve Lakh Fifty Thousand Only */
export function rupeesInWords(amount: number): string {
  const paise = Math.round(amount * 100);
  const part = paise % 100;
  return `Rupees ${spell(Math.floor(paise / 100)) || 'Zero'}${part ? ` and ${spell(part)} Paise` : ''} Only`.replace(/\s+/g, ' ');
}
const zone = { timeZone: 'Asia/Kolkata' } as const;
export const day = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', ...zone }) : '');
export const when = (d: string | null | undefined) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', ...zone }) : '');
export const words = (s: string) => { const t = s.toLowerCase().replaceAll('_', ' '); return t.charAt(0).toUpperCase() + t.slice(1); };
const ROLE_NAMES: Record<string, string> = {
  GM: 'General Manager', EV_MANAGER: 'Sales Manager (EV)', PV_MANAGER: 'Sales Manager (PV)', TL: 'Team Leader', SALES: 'Sales consultant', PDI_MANAGER: 'PDI Manager', TD_COORDINATOR: 'Test drive coordinator',
  INSURANCE_EXEC: 'Insurance desk', RTO_EXEC: 'Registration desk', CRM_EXEC: 'Customer relations',
};
export const roleName = (r: string) => ROLE_NAMES[r] ?? words(r);
export const isoDay = (d = new Date()) => d.toLocaleDateString('en-CA', zone);
export const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
export const whatsapp = (mobile: string, text: string) => `https://wa.me/91${mobile}?text=${encodeURIComponent(text)}`;

// ───────────── Pieces ─────────────
export function Page({ title, back, action, children }: { title: ReactNode; back?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <>
      <header className="page-head">
        <div>
          {back ? <a className="back" href={back}>‹ Back</a> : null}
          <h1>{title}</h1>
        </div>
        {action}
      </header>
      {children}
    </>
  );
}
export function Loader({ error, onRetry }: { error: string; onRetry: () => void }) {
  return error ? (
    <div className="empty" role="alert"><p>{error}</p><button className="btn" onClick={onRetry}>Try again</button></div>
  ) : (
    <div className="empty" role="status">Loading…</div>
  );
}
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;
export const Problem = ({ text }: { text: string }) => (text ? <p className="problem" role="alert">{text}</p> : null);

const TONES: Record<string, string> = {
  HOT: 'bad', WARM: 'warn', NEW: 'info', PENDING_APPROVAL: 'warn', APPROVED: 'good', REJECTED: 'bad', DONE: 'good', DELIVERED: 'good', BOOKED: 'good', VERIFIED: 'good',
  RECEIVED: 'warn', CANCELLED: 'bad', LOST: 'bad', WAITLISTED: 'warn', SCHEDULED: 'info', READY: 'warn', AVAILABLE: 'good', ALLOCATED: 'info', INACTIVE: 'bad', OUT: 'info',
};
const NAMES: Record<string, string> = { ALLOCATED: 'Allotted', WAITLISTED: 'Waiting for demo car', RECEIVED: 'To verify', PENDING_APPROVAL: 'Discount needs approval', READY: 'Open now' };
export const Tag = ({ value }: { value: string }) => <span className={`tag ${TONES[value] ?? ''}`}>{NAMES[value] ?? words(value)}</span>;

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint ? <small>{hint}</small> : null}</label>;
}
/** Big buttons instead of a dropdown, for short lists. */
export function Choice({ label, options, value, onChange }: { label: string; options: Array<{ value: string; label: string; note?: string }>; value: string; onChange: (v: string) => void }) {
  return (
    <fieldset className="field">
      <legend>{label}</legend>
      <div className="chips">
        {options.map((o) => (
          <button type="button" key={o.value} className={`chip ${o.value === value ? 'on' : ''}`} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
            {o.label}{o.note ? <small>{o.note}</small> : null}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
export function Tabs({ tabs, value, onChange }: { tabs: Array<[string, string]>; value: string; onChange: (v: string) => void }) {
  return <div className="tabs" role="group">{tabs.map(([v, l]) => <button key={v} className={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className="sheet" onClose={onClose} aria-label={title}>
      <header><h2>{title}</h2><button className="x" onClick={() => ref.current?.close()} aria-label="Close">×</button></header>
      {children}
    </dialog>
  );
}
/** A form with its own busy state and error line. */
export function ActionForm({ submit, label, tone = 'main', children }: { submit: (f: FormData) => Promise<unknown>; label: string; tone?: 'main' | 'danger'; children?: ReactNode }) {
  const { busy, error, run } = useAction();
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run(() => submit(f));
  };
  return (
    <form onSubmit={onSubmit}>
      {children}
      <Problem text={error} />
      <button className={`btn ${tone}`} disabled={busy}>{busy ? 'Saving…' : label}</button>
    </form>
  );
}
/** A button that opens a small form. `submit` closes it when the work succeeds. */
export function SheetButton({ label, title = label, save = label, tone = '', saveTone = 'main', submit, children }: { label: string; title?: string; save?: string; tone?: string; saveTone?: 'main' | 'danger'; submit: (f: FormData) => Promise<unknown>; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={`btn ${tone}`} onClick={() => setOpen(true)}>{label}</button>
      {open ? <Sheet title={title} onClose={() => setOpen(false)}><ActionForm label={save} tone={saveTone} submit={async (f) => { await submit(f); setOpen(false); }}>{children}</ActionForm></Sheet> : null}
    </>
  );
}
export const text = (f: FormData, name: string) => String(f.get(name) ?? '').trim();
export const Pager = ({ page, meta, onPage }: { page: number; meta: Meta; onPage: (p: number) => void }) =>
  (meta.totalPages ?? 1) > 1 ? (
    <div className="pager"><button className="btn" disabled={page <= 1} onClick={() => onPage(page - 1)}>Newer</button><span>{page} of {meta.totalPages}</span><button className="btn" disabled={page >= (meta.totalPages ?? 1)} onClick={() => onPage(page + 1)}>Older</button></div>
  ) : null;
