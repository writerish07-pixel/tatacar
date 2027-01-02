import { useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import { logout, post, renew, saveSession, session, whenSignedOut, type AuthUser, type Role } from './api';
import { ActionForm, Field, LiveContext, Page, useLoad, UserContext, useUser, when, roleName, Empty, Loader } from './ui';
import { Bookings, BookingPage } from './screens/Bookings';
import { Checks, Money, Reports } from './screens/Control';
import { Leads, LeadPage, NewLead } from './screens/Leads';
import { FirstPassword, Login } from './screens/Login';
import { QuotationPage, Quotations, QuoteRows, type QuoteRow } from './screens/Quotations';
import { QuoteBuilder } from './screens/QuoteForm';
import { SchemeCard, SchemeLetterPage, Schemes } from './screens/Schemes';
import { Imports, Settings, Staff } from './screens/Setup';
import { Pipeline } from './screens/Pipeline';
import { Drives, Stock } from './screens/Yard';

const BOSS: Role[] = ['OWNER', 'GM'];
const MANAGERS: Role[] = [...BOSS, 'EV_MANAGER', 'PV_MANAGER'];
const SALES: Role[] = [...MANAGERS, 'TL', 'SALES'];
const NAV: Array<{ to: string; label: string; roles?: Role[] }> = [
  { to: '#/', label: 'Today' },
  { to: '#/leads', label: 'Enquiries', roles: [...SALES, 'RECEPTION', 'CRM_EXEC'] },
  { to: '#/quotations', label: 'Quotations', roles: SALES },
  { to: '#/drives', label: 'Test drives', roles: [...SALES, 'TD_COORDINATOR'] },
  { to: '#/bookings', label: 'Bookings', roles: [...SALES, 'FINANCE_MANAGER', 'CASHIER_MANAGER', 'ACCOUNTS_MANAGER', 'ACCESSORIES_MANAGER', 'PDI_MANAGER', 'INSURANCE_EXEC', 'RTO_EXEC', 'CRM_EXEC'] },
  { to: '#/money', label: 'Money', roles: [...BOSS, 'CASHIER_MANAGER', 'ACCOUNTS_MANAGER'] },
  { to: '#/stock', label: 'Stock', roles: [...SALES, 'ACCOUNTS_MANAGER', 'PDI_MANAGER', 'TD_COORDINATOR'] },
  { to: '#/checks', label: 'Customer checks', roles: [...BOSS, 'CRM_EXEC', 'ACCOUNTS_MANAGER'] },
  { to: '#/reports', label: 'Reports', roles: [...MANAGERS, 'TL'] },
  { to: '#/staff', label: 'Staff', roles: BOSS },
  { to: '#/schemes', label: 'Scheme letters', roles: BOSS },
  { to: '#/import', label: 'Upload lists', roles: BOSS },
  { to: '#/settings', label: 'Settings', roles: BOSS },
];

function useHash(): string {
  const [hash, setHash] = useState(window.location.hash || '#/');
  useEffect(() => {
    const on = () => { setHash(window.location.hash || '#/'); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(() => session()?.user ?? null);
  useEffect(() => whenSignedOut(() => setUser(null)), []);
  if (!user) return <Login onLogin={setUser} />;
  return <UserContext value={user}>{user.mustChangePassword ? <FirstPassword onDone={setUser} /> : <Shell key={user.id} />}</UserContext>;
}

function Shell() {
  const user = useUser();
  const hash = useHash();
  const [live, setLive] = useState(0);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    const socket = io('/notifications', { auth: (cb) => cb({ token: session()?.accessToken }) });
    let timer: number | undefined;
    // Several changes often arrive together; one refresh is enough.
    const bump = () => { window.clearTimeout(timer); timer = window.setTimeout(() => setLive((n) => n + 1), 300); };
    socket.on('work.changed', bump);
    socket.on('disconnect', (reason) => {
      if (reason !== 'io server disconnect') return;
      // The sign-in had run out: renew it, then connect again.
      const token = session()?.accessToken;
      window.setTimeout(() => { if (token) void renew(token).then((ok) => ok && socket.connect()); }, 2000);
    });
    const back = () => { if (document.visibilityState === 'visible') bump(); };
    document.addEventListener('visibilitychange', back);
    const slow = window.setInterval(bump, 120000);
    return () => { socket.close(); window.clearTimeout(timer); window.clearInterval(slow); document.removeEventListener('visibilitychange', back); };
  }, []);

  const nav = useMemo(() => NAV.filter((n) => !n.roles || n.roles.includes(user.role)), [user.role]);
  const here = `#/${hash.split('/')[1] ?? ''}`;
  const link = (n: (typeof NAV)[number]) => <a key={n.to} href={n.to} className={here === n.to ? 'on' : ''} aria-current={here === n.to ? 'page' : undefined} onClick={() => setMenu(false)}>{n.label}</a>;
  const small = nav.length > 4 ? nav.slice(0, 3) : nav;

  return (
    <LiveContext value={live}>
      <div className="shell">
        <aside className="side">
          <strong className="brand"><img src="/icon.svg" alt="" /> AKAR DOS</strong>
          <nav aria-label="Main">{nav.map(link)}</nav>
          <a className="me" href="#/me"><b>{user.name}</b><small>{roleName(user.role)}</small></a>
        </aside>
        <div className="top"><strong>AKAR DOS</strong><Bell /><a href="#/me">{user.name.split(' ')[0]}</a></div>
        <main className="content"><Route hash={hash} /></main>
        {menu ? <nav className="more" aria-label="More">{nav.slice(3).map(link)}</nav> : null}
        <nav className="bottom" aria-label="Main">
          {small.map(link)}
          {nav.length > 4 ? <button className={menu ? 'on' : ''} aria-expanded={menu} onClick={() => setMenu(!menu)}>More</button> : null}
        </nav>
      </div>
    </LiveContext>
  );
}

interface Note { id: string; title: string; message: string; status: string; type: string; entityType: string | null; entityId: string | null; createdAt: string }
function Bell() {
  const { data } = useLoad<Note[]>('/notifications?pageSize=50');
  const n = data?.filter((x) => x.status === 'UNREAD').length ?? 0;
  return <a href="#/alerts" className="bell">Alerts{n ? <b>{n > 49 ? '50+' : n}</b> : null}</a>;
}

function Route({ hash }: { hash: string }) {
  const [, name, id, extra, last] = hash.split('/');
  switch (name) {
    case '': return <Today />;
    case 'alerts': return <Alerts />;
    case 'me': return <Me />;
    case 'leads': return id === 'view' ? <Leads key={extra} start={extra} /> : id === 'new' ? <NewLead key={extra ?? 'lead'} toQuote={extra === 'quote'} /> : id && extra === 'quote' ? <QuoteBuilder key={last ?? 'new'} leadId={id} from={last} /> : id ? <LeadPage id={id} /> : <Leads />;
    case 'quotations': return id === 'view' ? <Quotations key={extra} start={extra} /> : id ? <QuotationPage id={id} /> : <Quotations />;
    case 'bookings': return id === 'view' ? <Bookings key={extra} start={extra} /> : id ? <BookingPage id={id} /> : <Bookings />;
    case 'drives': return <Drives />;
    case 'stock': return <Stock />;
    case 'money': return <Money />;
    case 'checks': return <Checks />;
    case 'reports': return <Reports />;
    case 'staff': return <Staff />;
    case 'schemes': return id ? <SchemeLetterPage key={id} id={id} /> : <Schemes />;
    case 'import': return <Imports />;
    case 'settings': return <Settings />;
    default: return <Empty>This page does not exist. <a href="#/">Go to Today</a></Empty>;
  }
}

function linkFor(type: string | null, id: string | null): string {
  switch (type) {
    case 'lead': return `#/leads/${id}`;
    case 'quotation': return `#/quotations/${id}`;
    case 'booking': return `#/bookings/${id}`;
    case 'test_drive': return '#/drives';
    case 'schemes': return '#/schemes';
    case 'payment': case 'refund': return '#/money';
    case 'check': case 'checks': return '#/checks';
    default: return '#/';
  }
}

interface Task { id: string; title: string; description: string | null; dueAt: string | null; priority: string; entityType: string | null; entityId: string | null; createdAt: string; completedAt: string | null }
/** For the owner and GM: what the whole showroom has quoted, and the link that opens a new quotation. */
function QuotationRecords() {
  const { data, error, reload } = useLoad<QuoteRow[]>('/quotations?view=all');
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/#/leads/new/quote`;
  return (
    <section>
      <h2 className="group">Latest quotations</h2>
      {!data ? <Loader error={error} onRetry={reload} /> : data.length === 0 ? <p className="muted">No quotation yet.</p> : <QuoteRows rows={data.slice(0, 10)} />}
      <div className="actions">
        <a className="btn" href="#/quotations/view/all">All quotation records</a>
        <button className="btn" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => window.prompt('Copy this link', link))}>{copied ? 'Link copied' : 'Copy link for staff'}</button>
      </div>
      <p className="muted">The link opens a new quotation after sign-in with the person's own Login ID.</p>
    </section>
  );
}

function Today() {
  const user = useUser();
  const { data, error, reload } = useLoad<{ actionRequired: Task[]; overdue: Task[]; dueToday: Task[]; completedToday: Task[] }>('/tasks/my-work');
  const tiles = useLoad<Array<{ label: string; count: number; to: string }>>('/dashboard').data;
  if (!data) return <Page title="Today"><Loader error={error} onRetry={reload} /></Page>;
  const now = new Date().toISOString();
  const late = [...data.overdue, ...data.dueToday.filter((t) => t.dueAt! < now)];
  const today = data.dueToday.filter((t) => t.dueAt! >= now);
  const open = data.actionRequired.filter((t) => !t.dueAt);
  const later = data.actionRequired.filter((t) => t.dueAt);
  const list = (title: string, tasks: Task[], tone = '') =>
    tasks.length === 0 ? null : (
      <section>
        <h2 className="group">{title} <span>{tasks.length}</span></h2>
        <div className="rows">
          {tasks.map((t) => (
            <a key={t.id} className={`row ${tone}`} href={linkFor(t.entityType, t.entityId)}>
              <span><b>{t.title}</b><small>{t.description}</small></span>
              <small className="right">{t.dueAt ? when(t.dueAt) : `Since ${when(t.createdAt)}`}</small>
            </a>
          ))}
        </div>
      </section>
    );
  const none = late.length + today.length + open.length + later.length === 0;
  return (
    <Page title={`Hello, ${user.name.split(' ')[0]}`} action={<div className="actions">
      {['SALES', 'RECEPTION', 'TL', 'GM', 'OWNER'].includes(user.role) ? <a className={SALES.includes(user.role) ? 'btn' : 'btn main'} href="#/leads/new">New enquiry</a> : null}
      {SALES.includes(user.role) ? <a className="btn main" href="#/leads/new/quote">New quotation</a> : null}
    </div>}>
      {SALES.includes(user.role) ? <Pipeline team={user.role !== 'SALES'} /> : null}
      {tiles?.length && (!SALES.includes(user.role) || BOSS.includes(user.role)) ? <div className="tiles">{tiles.map((t) => <a key={t.label} href={t.to}><b>{t.count}</b><span>{t.label}</span></a>)}</div> : null}
      {none ? <Empty>Nothing is waiting for you. New work appears here by itself.</Empty> : null}
      {list('Late', late, 'late')}
      {list('Waiting for you', open, 'due')}
      {list('Today', today, 'due')}
      {list('Later', later)}
      {BOSS.includes(user.role) ? <><QuotationRecords /><SchemeCard /></> : null}
      {data.completedToday.length ? <p className="muted">{data.completedToday.length} finished today</p> : null}
    </Page>
  );
}

function Alerts() {
  const { data, error, reload } = useLoad<Note[]>('/notifications?pageSize=50');
  if (!data) return <Page title="Alerts"><Loader error={error} onRetry={reload} /></Page>;
  return (
    <Page title="Alerts" action={data.some((n) => n.status === 'UNREAD') ? <button className="btn" onClick={() => void post('/notifications/read-all').then(reload)}>Mark all read</button> : null}>
      {data.length === 0 ? <Empty>No alerts yet.</Empty> : null}
      <div className="rows">
        {data.map((n) => (
          <a key={n.id} className={`row ${n.status === 'UNREAD' ? (n.type === 'ALERT' ? 'late' : 'due') : ''}`} href={linkFor(n.entityType, n.entityId)} onClick={() => { if (n.status === 'UNREAD') void post(`/notifications/${n.id}/read`).then(reload); }}>
            <span><b>{n.title}</b><small>{n.message}</small></span><small className="right">{when(n.createdAt)}</small>
          </a>
        ))}
      </div>
    </Page>
  );
}

function Me() {
  const user = useUser();
  const [done, setDone] = useState(false);
  return (
    <Page title={user.name} action={<button className="btn" onClick={() => void logout()}>Sign out</button>}>
      <p className="muted">{user.salesTeamId}, {roleName(user.role)}</p>
      <section className="card narrow">
        <h2>Change password</h2>
        {done ? <p role="status">Password changed. Other devices are signed out.</p> : (
          <ActionForm label="Change password" submit={async (f) => { saveSession(await post('/auth/password', { current: String(f.get('current')), next: String(f.get('next')) })); setDone(true); }}>
            <Field label="Current password"><input name="current" type="password" autoComplete="current-password" required /></Field>
            <Field label="New password" hint="At least 8 characters"><input name="next" type="password" autoComplete="new-password" minLength={8} maxLength={72} required /></Field>
          </ActionForm>
        )}
      </section>
    </Page>
  );
}
