import { useEffect, useState } from 'react';
import readXlsxFile from 'read-excel-file/universal-single-thread';
import { strFromU8, unzipSync } from 'fflate';
import { get, patch, post, type Role } from '../api';
import { ActionForm, Field, Loader, Page, Problem, Sheet, Tag, text, useAction, useLoad, useUser, roleName, when } from '../ui';

const ROLES: Role[] = ['OWNER', 'GM', 'EV_MANAGER', 'PV_MANAGER', 'TL', 'SALES', 'RECEPTION', 'TD_COORDINATOR', 'CASHIER_MANAGER', 'ACCOUNTS_MANAGER', 'FINANCE_MANAGER', 'ACCESSORIES_MANAGER', 'PDI_MANAGER', 'INSURANCE_EXEC', 'RTO_EXEC', 'CRM_EXEC'];
interface Person { id: string; salesTeamId: string; name: string; role: Role; vehicleType: string; teamLeaderId: string | null; managerId: string | null; discountCap: string | null; status: string; lastLoginAt: string | null }

const SM: Role[] = ['EV_MANAGER', 'PV_MANAGER'];
/** Job, then the seniors above it: GM, sales manager, team leader. Each list depends on the one before; posts nobody holds are left out. */
function JobFields({ people, person, roles }: { people: Person[]; person: Person | null; roles: Role[] }) {
  const [role, setRole] = useState<Role>(person?.role ?? 'SALES');
  const up = (x: Person | undefined) => people.find((s) => x && s.id === (x.teamLeaderId ?? x.managerId));
  const above = (x: Person | null, posts: Role[]) => { let at = x ? up(x) : undefined; while (at && !posts.includes(at.role)) at = up(at); return at?.id ?? ''; };
  const free = people.filter((x) => x.status === 'ACTIVE' && x.id !== person?.id);
  const gms = free.filter((x) => x.role === 'GM');
  const [gm, setGm] = useState(above(person, ['GM']) || (!person && gms.length === 1 ? gms[0].id : ''));
  const [sm, setSm] = useState(above(person, SM));
  const [tl, setTl] = useState(above(person, ['TL']));
  const under = (x: Person, id: string, posts: Role[]) => !id || above(x, posts) === id;
  const sms = free.filter((x) => SM.includes(x.role) && under(x, gm, ['GM']));
  const tls = free.filter((x) => x.role === 'TL' && under(x, sm, SM) && under(x, gm, ['GM']));
  const show = { gm: role === 'SALES' || role === 'TL' || SM.includes(role), sm: role === 'SALES' || role === 'TL', tl: role === 'SALES' };
  const pick = (label: string, list: Person[], value: string, set: (v: string) => void) => (list.length ? <Field label={label}><select value={value} onChange={(e) => set(e.target.value)}><option value="">None</option>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field> : null);
  const has = (list: Person[], id: string) => (list.some((x) => x.id === id) ? id : '');
  return (
    <>
      <Field label="Job"><select name="role" value={role} onChange={(e) => setRole(e.target.value as Role)}>{roles.map((r) => <option key={r} value={r}>{roleName(r)}</option>)}</select></Field>
      {show.gm ? pick('General Manager', gms, gm, (v) => { setGm(v); setSm(''); setTl(''); }) : null}
      {show.sm ? pick('Sales Manager', sms, has(sms, sm), (v) => { setSm(v); setTl(''); }) : null}
      {show.tl ? pick('Team Leader', tls, has(tls, tl), setTl) : null}
      <input type="hidden" name="reportsTo" value={(show.tl && has(tls, tl)) || (show.sm && has(sms, sm)) || (show.gm && gm) || ''} />
    </>
  );
}

const SELL_ORDER: Role[] = ['GM', ...SM, 'TL', 'SALES'];
interface Placed { person: Person; depth: number; under: number }
/** GM, then each sales manager, each team leader and their salespeople. Someone without a senior starts a branch of their own. */
function branches(people: Person[]): Placed[][] {
  const sellers = people.filter((x) => SELL_ORDER.includes(x.role)).sort((a, b) => SELL_ORDER.indexOf(a.role) - SELL_ORDER.indexOf(b.role) || a.name.localeCompare(b.name));
  const seniorOf = (x: Person) => sellers.find((s) => s.id === (x.teamLeaderId ?? x.managerId) && SELL_ORDER.indexOf(s.role) < SELL_ORDER.indexOf(x.role));
  const branch = (x: Person, depth: number): Placed[] => {
    const team = sellers.filter((s) => seniorOf(s)?.id === x.id).flatMap((s) => branch(s, depth + 1));
    return [{ person: x, depth, under: team.length }, ...team];
  };
  return sellers.filter((x) => !seniorOf(x)).map((x) => branch(x, 0));
}

/** Easy to read aloud and to type: no capitals, and no letters or digits that look alike. */
function easyPassword(): string {
  const n = crypto.getRandomValues(new Uint32Array(10));
  const of = (set: string, i: number) => set[n[i] % set.length];
  return [0, 2, 4].map((i) => of('bdfghjkmnprstvz', i) + of('aeu', i + 1)).join('') + [6, 7, 8, 9].map((i) => of('23456789', i)).join('');
}
function PasswordField({ person }: { person: Person | null }) {
  const [value, setValue] = useState('');
  return (
    <>
      <Field label={person ? 'New password' : 'First password'} hint={`At least 8 characters, no spaces. ${person ? 'Leave empty to keep the old one. ' : ''}At the first sign-in the person must choose their own.`}>
        <input name="password" type="text" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} minLength={8} maxLength={72} required={!person} value={value} onChange={(e) => setValue(e.target.value)} />
      </Field>
      <button type="button" className="btn make" onClick={() => setValue(easyPassword())}>Make a password</button>
    </>
  );
}
interface Given { name: string; login: string; password: string }
/** What to hand to the person. The password is shown only now: the app keeps no readable copy. */
function GivenLogin({ given, onClose }: { given: Given; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const message = [`AKAR DOS login for ${given.name}`, window.location.origin, `Login ID: ${given.login}`, ...(given.password ? [`Password: ${given.password}`, 'You will choose your own password at the first sign-in.'] : ['Password: not changed'])].join('\n');
  return (
    <Sheet title="Login is ready" onClose={onClose}>
      <p>Give these to {given.name} only.{given.password ? ' The password cannot be shown again later.' : ''}</p>
      <pre className="given">{message}</pre>
      <div className="actions">
        <button className="btn main" onClick={() => void navigator.clipboard.writeText(message).then(() => setCopied(true), () => window.prompt('Copy this', message))}>{copied ? 'Copied' : 'Copy'}</button>
        {'share' in navigator ? <button className="btn" onClick={() => void navigator.share({ text: message }).catch(() => undefined)}>Share</button> : null}
      </div>
    </Sheet>
  );
}

/** Staff can be more than one page. The password is set on the person, so every login must be listed. */
function useStaff() {
  const live = useLoad<Person[]>('/users?page=1&pageSize=100&sortOrder=asc');
  const [more, setMore] = useState<Person[] | null>(null);
  const pages = live.meta.totalPages ?? 1;
  useEffect(() => {
    if (!live.data || pages < 2) { setMore(null); return; }
    let stale = false;
    void Promise.all(Array.from({ length: pages - 1 }, (_, i) => get<Person[]>(`/users?page=${i + 2}&pageSize=100&sortOrder=asc`))).then((rest) => { if (!stale) setMore(rest.flat()); });
    return () => { stale = true; };
  }, [live.data, pages]);
  return { ...live, data: live.data && (pages < 2 || more) ? [...live.data, ...(more ?? [])] : null };
}

export function Staff() {
  const me = useUser();
  const { data, error, reload } = useStaff();
  const [edit, setEdit] = useState<Person | 'new' | null>(null);
  const [given, setGiven] = useState<Given | null>(null);
  const files = useAction();
  const [limits, setLimits] = useState<Record<string, string>>({});
  const save = useAction();
  if (!data) return <Page title="Staff"><Loader error={error} onRetry={reload} /></Page>;
  const p = edit === 'new' ? null : edit;
  const active = data.filter((x) => x.status === 'ACTIVE');
  const others = active.filter((x) => !SELL_ORDER.includes(x.role)).sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.name.localeCompare(b.name));
  const off = data.filter((x) => x.status !== 'ACTIVE');
  const now = (x: Person) => String(Number(x.discountCap ?? 0) || '');
  const changed = active.filter((x) => limits[x.id] !== undefined && (limits[x.id] || '0') !== (now(x) || '0'));
  const row = ({ person: x, depth, under }: Placed) => (
    <div className={`row person at${depth} ${under ? 'lead' : ''}`} key={x.id}>
      <button className="who" onClick={() => setEdit(x)}><b>{x.name}</b><small>{roleName(x.role)}{under ? `, ${under} ${under === 1 ? 'person' : 'people'}` : ''}. {x.salesTeamId}{x.status === 'ACTIVE' && !x.lastLoginAt ? <em>. Not signed in yet</em> : null}</small></button>
      {x.status !== 'ACTIVE' ? <Tag value={x.status} /> : x.role === 'GM' ? <small className="right">No limit</small> : SELL_ORDER.includes(x.role) ? (
        <label className="cap"><small>Discount allowed ₹</small><input type="number" inputMode="numeric" min={0} max={10000000} placeholder="0" aria-label={`Discount allowed for ${x.name}`} value={limits[x.id] ?? now(x)} onChange={(e) => setLimits({ ...limits, [x.id]: e.target.value })} /></label>
      ) : null}
    </div>
  );
  const flat = (list: Person[]) => <div className="rows">{list.map((person) => row({ person, depth: 0, under: 0 }))}</div>;
  return (
    <Page title="Staff" action={<button className="btn main" onClick={() => setEdit('new')}>Add person</button>}>
      <p className="muted">Press a name to change the person. Discount allowed is the most they may give on a car without approval. At 0, the limit in the price list counts; if the car has none, they always ask.</p>
      {active.some((x) => x.role === 'GM') && active.some((x) => SM.includes(x.role)) ? null : <p className="notice">Add {[!active.some((x) => x.role === 'GM') && 'the General Manager', !active.some((x) => SM.includes(x.role)) && 'the sales managers'].filter(Boolean).join(' and ')} with Add person. Then press each team leader's name and choose who is above them.</p>}
      <section className="card">
        <h2>Logins for many people</h2>
        <p className="muted">Download a file, fill it in Excel, then upload it under <a href="#/import">Upload lists</a>. {active.filter((x) => !x.lastLoginAt).length} of {active.length} people have not signed in yet.</p>
        <Problem text={files.error} />
        <div className="rows">{FILES.filter(([file]) => file === 'logins' || file === 'newstaff').map(([file, label, note]) => <button className="row" key={file} disabled={files.busy} onClick={() => void files.run(() => download(file))}><span><b>{label}</b><small>{note}</small></span><span className="right">Download</span></button>)}</div>
      </section>
      <h2 className="group">Sales team <span>{active.filter((x) => SELL_ORDER.includes(x.role)).length}</span></h2>
      {branches(active).map((b) => <div className="rows branch" key={b[0].person.id}>{b.map(row)}</div>)}
      {others.length ? <><h2 className="group">Owner and other departments <span>{others.length}</span></h2>{flat(others)}</> : null}
      {off.length ? <><h2 className="group">Switched off <span>{off.length}</span></h2>{flat(off)}</> : null}
      {changed.length || save.error ? (
        <div className="savebar">
          <Problem text={save.error} />
          <button className="btn" disabled={save.busy} onClick={() => setLimits({})}>Undo</button>
          <button className="btn main" disabled={save.busy || !changed.length} onClick={() => void save.run(async () => {
            try {
              for (const x of changed) {
                const amount = Number(limits[x.id] || 0);
                if (!Number.isFinite(amount) || amount < 0 || amount > 10000000) throw new Error(`Write a correct amount for ${x.name}`);
                await patch(`/users/${x.id}`, { discountCap: amount });
              }
              setLimits({});
            } finally { reload(); }
          })}>{save.busy ? 'Saving…' : `Save ${changed.length} discount ${changed.length === 1 ? 'limit' : 'limits'}`}</button>
        </div>
      ) : null}
      {edit ? (
        <Sheet key={p?.id ?? 'new'} title={p ? p.name : 'Add person'} onClose={() => setEdit(null)}>
          <ActionForm label="Save" submit={async (f) => {
            const body = { name: text(f, 'name'), role: text(f, 'role'), vehicleType: text(f, 'type'), reportsToId: text(f, 'reportsTo') || (p ? null : undefined), discountCap: Number(text(f, 'cap') || 0), salesTeamId: text(f, 'login').toUpperCase(), ...(text(f, 'password') ? { password: text(f, 'password') } : {}) };
            const saved = p ? await patch<Person>(`/users/${p.id}`, { ...body, status: text(f, 'status') }) : await post<Person>('/users', body);
            setEdit(null);
            if (saved.status === 'ACTIVE' && (body.password || saved.salesTeamId !== p?.salesTeamId)) setGiven({ name: saved.name, login: saved.salesTeamId, password: body.password ?? '' });
            reload();
          }}>
            <Field label="Name"><input name="name" required minLength={2} defaultValue={p?.name} /></Field>
            <Field label="Login ID" hint={`${p ? 'The person signs in with this, not with the name. You can change it. ' : ''}Letters, digits and _ only, like RAVI_01`}><input name="login" required pattern="[A-Za-z0-9_]{3,64}" defaultValue={p?.salesTeamId} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} /></Field>
            <PasswordField person={p} />
            <JobFields people={data} person={p} roles={ROLES.filter((r) => r !== 'OWNER' || me.role === 'OWNER' || p?.role === 'OWNER')} />
            <Field label="Sells"><select name="type" defaultValue={p?.vehicleType ?? 'ALL'}><option value="ALL">EV and PV</option><option value="EV">EV</option><option value="PV">PV</option></select></Field>
            <Field label="Extra discount limit (₹)" hint="The most this person may give on any car without approval. At 0, the limit in the price list counts."><input name="cap" type="number" min={0} defaultValue={Number(p?.discountCap ?? 0)} /></Field>
            {p ? <Field label="Login"><select name="status" defaultValue={p.status}><option value="ACTIVE">Working</option><option value="INACTIVE">Switched off</option></select></Field> : null}
          </ActionForm>
          {p ? <p className="muted">{p.lastLoginAt ? `Last signed in ${when(p.lastLoginAt)}.` : 'Has not signed in yet.'}</p> : null}
        </Sheet>
      ) : null}
      {given ? <GivenLogin given={given} onClose={() => setGiven(null)} /> : null}
    </Page>
  );
}

type Cell = string | number | boolean | null;
interface Kind { value: string; label: string; help: string; /** What Replace does. Lists without it are only added to and changed. */ full?: string; match: (has: (...names: string[]) => boolean, count: number) => boolean }
/** In the order they must be uploaded: colours need the prices, stock takes its names from the prices. */
const KINDS: Kind[] = [
  { value: 'prices', label: 'Price list', help: 'One row for each variant and year: ex-showroom price, schemes, registration, insurance, warranty and the discount limits. Fills every dropdown.', full: 'Cars not in this file can no longer be quoted', match: (has) => has('year') && has('variant') && has('esp', 'exshowroom', 'exshowroomprice') && !has('quotationid') },
  { value: 'colours', label: 'Colours', help: 'One row for each colour of a variant.', full: 'Each car in this file keeps only the colours written here', match: (has) => has('variant') && has('colorname', 'colourname', 'colour', 'color') && !has('vc') && !has('year') && !has('manufacturingyear', 'material') },
  { value: 'accessories', label: 'Accessories', help: 'Name and price for each model. ALL fits every car.', full: 'Accessories not in this file are no longer offered', match: (has) => has('name') && has('ppl', 'model') && has('amount', 'price') },
  { value: 'coatings', label: 'Coatings', help: 'Ceramic, Teflon and so on, with the price.', full: 'Coatings not in this file are removed', match: (has) => has('vas', 'coating') && has('amount', 'price') },
  { value: 'banks', label: 'Loan banks', help: 'Banks for loans through the showroom.', full: 'Banks not in this file are removed', match: (has, n) => n <= 2 && has('hpn', 'bank') },
  { value: 'details', label: 'Dealer details', help: 'Address, GST number, bank account and terms for the printed papers.', match: (has) => has('setting') && has('value') },
  { value: 'stock', label: 'Stock', help: "Your cars by chassis number. Your STOCK and DEMO tabs and Tata's DealerStock sheet work as they are. A car with a customer's name is blocked.", full: 'Cars not in this file are taken out of stock. Allotted and demo cars stay', match: (has) => has('chasisno', 'chassisno', 'chassis', 'vin', 'chassisnumber') && has('variant', 'productline') && !has('region', 'dealercode') },
  { value: 'newstaff', label: 'New staff', help: 'People who are not in the app yet, with their first login. Seniors first.', match: (has) => has('newloginid') && has('firstpassword') },
  { value: 'logins', label: 'Login IDs and passwords', help: 'New Login IDs and passwords for people already in the app. Nothing else about them changes.', match: (has) => has('currentloginid') && has('newpassword') },
  { value: 'staff', label: 'Staff', help: 'Logins, jobs and who reports to whom. Seniors first.', match: (has) => has('loginid', 'salesteamid') && has('role') },
  { value: 'leads', label: 'Enquiries', help: 'Customers to follow up. Without a salesperson they are shared out in turn.', match: (has) => has('mobile') && has('name', 'customername') && has('model') && has('fuel') },
];
const FILES: Array<[string, string, string]> = [
  ['prices', 'Price list', 'Prices, colours, accessories, coatings and banks. The only file that can add a new variant'],
  ['stock', 'Stock', 'Model, fuel, variant, year and colour from dropdowns'],
  ['logins', 'Login IDs and passwords', 'Everyone already in the app. Fill the Login ID and password beside each name'],
  ['newstaff', 'New staff', 'Empty sheet to add many people, with job and senior from dropdowns'],
  ['staff', 'Staff', 'Everyone, to change jobs, seniors and limits'],
  ['details', 'Dealer details', 'Address, GST, bank account, terms'],
  ['leads', 'Enquiries', 'Customers to follow up, model and salesperson from dropdowns'],
];
async function download(kind: string) {
  const { name, base64 } = await get<{ name: string; base64: string }>(`/templates/${kind}`);
  const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function parseCsv(input: string): string[][] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const s = input.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows[rows.length - 1].push(cell); cell = ''; }
    else if (c === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows[rows.length - 1].push(cell);
  return rows;
}
interface FoundSheet { name: string; kind: Kind | null; rows: Array<Record<string, Cell>>; /** Row numbers in Excel. */ lines: number[]; /** Demo cars only: never the whole stock. */ part?: boolean; /** Set when the sheet does not say the year of its cars. */ year?: number }
const plain = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const cell = (v: unknown): Cell => (v instanceof Date ? (Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10)) : typeof v === 'number' || typeof v === 'boolean' ? v : v === null || v === undefined ? null : String(v));

/** Hidden tabs are old copies: last month's stock, closed reports. */
async function hiddenSheets(file: File): Promise<Set<string>> {
  const book = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (f) => f.name === 'xl/workbook.xml' })['xl/workbook.xml'];
  if (!book) return new Set();
  const xml = new DOMParser().parseFromString(strFromU8(book), 'application/xml');
  return new Set([...xml.getElementsByTagNameNS('*', 'sheet')].filter((s) => /hidden/i.test(s.getAttribute('state') ?? '')).map((s) => s.getAttribute('name') ?? ''));
}

/** The showroom's price tab: a block for each model, each with its own headings, a date above it and notes below. */
const isPriceTab = (keys: Set<string>) => keys.has('esp') && !keys.has('year') && ['rto', 'rtototal'].some((k) => keys.has(k)) && ['variant', 'pl', 'model'].some((k) => keys.has(k));
function headings(row: unknown[]): string[] {
  const heads = row.map((h) => String(h ?? '').replace(/\s+/g, ' ').trim());
  const keys = new Set(heads.map(plain));
  if (!isPriceTab(keys) || keys.has('variant') || keys.has('pl')) return heads;
  return heads.map((h) => (plain(h) === 'model' ? 'Variant' : h));
}

/** Reads every sheet and tells what each one is from its headings. Headings may come again further down, in another order. */
async function readSheets(file: File): Promise<FoundSheet[]> {
  if (!/\.(csv|xlsx)$/i.test(file.name)) throw new Error('Choose an Excel (.xlsx) or CSV file. Save an old .xls file as .xlsx first.');
  const csv = /\.csv$/i.test(file.name);
  const hidden = csv ? new Set<string>() : await hiddenSheets(file);
  const sheets = csv
    ? [{ sheet: file.name, data: parseCsv(await file.text()) as unknown[][] }]
    : ((await readXlsxFile(file)) as unknown as Array<{ sheet: string; data: unknown[][] }>);
  const kindOf = (heads: string[]): Kind | null => {
    const keys = new Set(heads.map(plain).filter(Boolean));
    if (keys.size < 2 && !keys.has('hpn') && !keys.has('bank')) return null;
    return (isPriceTab(keys) ? KINDS[0] : KINDS.find((k) => k.match((...names) => names.some((n) => keys.has(n)), keys.size))) ?? null;
  };
  const found = sheets.filter(({ sheet }) => !hidden.has(sheet)).map(({ sheet, data }): FoundSheet => {
    const at = data.slice(0, 5).findIndex((r) => kindOf(headings(r)));
    if (at < 0) return { name: sheet, kind: null, rows: [], lines: [] };
    let heads = headings(data[at]);
    const kind = kindOf(heads)!;
    const priceTab = isPriceTab(new Set(heads.map(plain)));
    const demo = kind.value === 'stock' && heads.some((h) => plain(h) === 'demodiscount');
    const rows: FoundSheet['rows'] = [];
    const lines: number[] = [];
    let year: number | undefined;
    for (const r of data.slice(0, at)) year = yearIn(r) ?? year;
    for (let i = at + 1; i < data.length; i++) {
      const again = data[i].filter((c) => typeof c === 'string').length > 1 ? headings(data[i]) : [];
      if (again.length && kindOf(again) === kind && priceTab === isPriceTab(new Set(again.map(plain))) && (priceTab || again.filter((h) => heads.some((x) => plain(x) === plain(h) && h)).length >= Math.min(4, heads.filter(Boolean).length))) {
        // A heading left empty further down keeps its name from above, or a promised car would look free.
        const above = heads;
        heads = again.map((h, k) => h || (!priceTab && above[k] && !again.some((x) => plain(x) === plain(above[k])) ? above[k] : ''));
        continue;
      }
      if (demo && data[i].some((c) => /^sold$/i.test(String(c ?? '').trim())) && data[i].filter((c) => c !== null && c !== '').length < 4) break;
      if (data[i].every((c) => c === null || c === undefined || String(c).trim() === '')) continue;
      const row = Object.fromEntries(heads.map((n, k) => [n, cell(data[i][k])] as const).filter(([n]) => n));
      if (priceTab && !(Number(row.ESP) > 0)) { year = yearIn(data[i]) ?? year; continue; }
      if (kind.value === 'stock' && !Object.entries(row).some(([k, v]) => /^(chas+is|vin)/.test(plain(k)) && v && !(demo && /\s/.test(String(v))))) continue;
      if (demo) {
        // The tab has two status columns of its own.
        for (const k of Object.keys(row)) if (plain(k) === 'status') delete row[k];
        row.Status = 'Demo';
      }
      rows.push(row);
      lines.push(i + 1);
    }
    return { name: sheet, kind, rows, lines, part: demo, ...(priceTab ? { year: year ?? new Date().getFullYear() } : {}) };
  });
  return [...found, ...[...hidden].map((name): FoundSheet => ({ name, kind: null, rows: [], lines: [] }))];
}
const labelOf = (s: FoundSheet) => (s.part ? 'Demo cars' : s.kind!.label);
/** The year in a title such as "CURVV (01/12/2026)". */
const yearIn = (row: unknown[]): number | undefined => Number(row.map((c) => /\(\s*\d{1,2}\/\d{1,2}\/(20\d\d)\s*\)/.exec(String(c ?? ''))?.[1]).find(Boolean)) || undefined;

interface Result { added: number; updated: number; errors: Array<{ row: number; message: string }>; notes: string[] }
export function Imports() {
  const [sheets, setSheets] = useState<FoundSheet[] | null>(null);
  const [off, setOff] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  const missing = useLoad<Array<{ what: string; list: string; items: string[] }>>('/missing');
  const [results, setResults] = useState<Array<{ sheet: FoundSheet; result: Result }>>([]);
  const [doing, setDoing] = useState('');
  const act = useAction();
  const files = useAction();
  const known = (sheets ?? []).filter((s) => s.kind && s.rows.length).sort((a, b) => KINDS.indexOf(a.kind!) - KINDS.indexOf(b.kind!));
  const chosen = known.filter((s) => !off.includes(s.name));
  const replaceable = chosen.filter((s) => s.kind!.full && !s.part);
  const upload = (full: boolean) => {
    setAsking(false);
    void act.run(async () => {
      setResults([]);
      const big = chosen.find((s) => s.rows.length > 5000);
      if (big) throw new Error(`Sheet ${big.name} has more than 5,000 rows. Split it into two files.`);
      const twice = replaceable.find((s, i) => replaceable.findIndex((x) => x.kind === s.kind) !== i);
      if (full && twice) throw new Error(`There are two sheets for ${labelOf(twice).toLowerCase()}. The second would remove the first. Untick one, or choose Update.`);
      for (const sheet of chosen) {
        setDoing(labelOf(sheet));
        const result = await post<Result>(`/import/${sheet.kind!.value}`, { rows: sheet.year ? sheet.rows.map((row) => ({ ...row, Year: sheet.year! })) : sheet.rows, full: full && replaceable.includes(sheet) });
        setResults((r) => [...r, { sheet, result }]);
      }
    }).finally(() => { setDoing(''); missing.reload(); });
  };
  const flip = (list: string[], name: string, on: boolean) => (on ? [...list, name] : list.filter((x) => x !== name));
  return (
    <Page title="Upload lists">
      <section className="card">
        <Field label="Excel or CSV files" hint="You can choose several files together. Your own STOCK SHEET workbook works too. The app reads the headings, picks the tabs it can use and leaves out hidden tabs."><input type="file" accept=".xlsx,.csv" multiple onChange={(e) => { const picked = [...(e.target.files ?? [])]; setSheets(null); setResults([]); setOff([]); if (picked.length) void act.run(async () => { const found: FoundSheet[] = []; for (const f of picked) found.push(...(await readSheets(f)).map((s) => (picked.length > 1 ? { ...s, name: `${s.name} (${f.name})` } : s))); setSheets(found); }); }} /></Field>
        <Problem text={act.error} />
        {act.busy && !sheets ? <p role="status">Reading the file…</p> : null}
        {sheets && known.length === 0 ? <p className="notice">No sheet in this file has the headings of a list. Use the files below.</p> : null}
        {known.length ? (
          <>
            <div className="checks">
              {known.map((s) => (
                <div key={s.name}>
                  <label className="check"><input type="checkbox" checked={!off.includes(s.name)} onChange={(e) => setOff(flip(off, s.name, !e.target.checked))} /><span>{labelOf(s)}<small>Sheet {s.name}, {s.rows.length} rows</small></span></label>
                  {s.year && !off.includes(s.name) ? <Field label="Year these cars were made"><input type="number" min={2020} max={2100} value={s.year} onChange={(e) => setSheets(sheets!.map((x) => (x === s ? { ...x, year: Number(e.target.value) } : x)))} /></Field> : null}
                </div>
              ))}
            </div>
            {sheets!.length > known.length ? <p className="muted">Not used, or hidden: {sheets!.filter((s) => !known.includes(s)).map((s) => s.name).join(', ')}</p> : null}
            <button className="btn main" disabled={act.busy || chosen.length === 0} onClick={() => (replaceable.length ? setAsking(true) : upload(false))}>{act.busy ? `Uploading ${doing.toLowerCase()}…` : `Upload ${chosen.map((s) => labelOf(s).toLowerCase()).join(', ')}`}</button>
          </>
        ) : null}
        {asking ? (
          <Sheet title="Update or replace?" onClose={() => setAsking(false)}>
            <p><b>Update</b> adds what is new and changes what is in the file. Everything else stays as it is. An empty cell keeps the old value.</p>
            <button className="btn main wide" onClick={() => upload(false)}>Update</button>
            <p><b>Replace</b> also removes what is not in the file:</p>
            <ul>{replaceable.map((s) => <li key={s.name}>{labelOf(s)}: {s.kind!.full!.charAt(0).toLowerCase() + s.kind!.full!.slice(1)}.</li>)}</ul>
            <button className="btn danger wide" onClick={() => upload(true)}>Replace</button>
            <p className="muted">Staff, enquiries and dealer details are never removed by an upload.</p>
          </Sheet>
        ) : null}
        <div role="status">
          {results.map(({ sheet, result }) => (
            <div key={sheet.name} className="upload-result">
              <p><b>{labelOf(sheet)}: {result.added} added, {result.updated} updated{result.errors.length ? `, ${result.errors.length} not taken` : ''}.</b></p>
              {result.notes.map((n) => <p className="muted" key={n}>{n}</p>)}
              {result.errors.length ? <div className="scroll"><table className="data"><thead><tr><th>Row</th><th>Problem</th></tr></thead><tbody>{result.errors.slice(0, 200).map((e) => <tr key={e.row}><td>{sheet.lines[e.row - 2]}</td><td>{e.message}</td></tr>)}</tbody></table></div> : null}
            </div>
          ))}
        </div>
      </section>
      {missing.data?.length ? (
        <section className="card">
          <h2>Missing data</h2>
          <p className="muted">Fill these in the Excel file named beside each one, then upload it and choose Update.</p>
          {missing.data.map((m) => (
            <details key={m.what} className="more-fields">
              <summary>{m.what}: {m.items.length}</summary>
              <p className="muted">File: {m.list}</p>
              <ul>{m.items.map((x, i) => <li key={`${x}${i}`}>{x}</li>)}</ul>
            </details>
          ))}
        </section>
      ) : null}
      <section className="card">
        <h2>Excel files to fill</h2>
        <p className="muted">Made from your lists as they are now, with dropdowns to choose from. Download, change or add rows, and upload the file above. Upload the price list first: the other files take their cars from it.</p>
        <Problem text={files.error} />
        <div className="rows">{FILES.map(([file, label, note]) => <button className="row" key={file} disabled={files.busy} onClick={() => void files.run(() => download(file))}><span><b>{label}</b><small>{note}</small></span><span className="right">Download</span></button>)}</div>
      </section>
      <section className="card">
        <h2>What each list does</h2>
        <dl>{KINDS.map((k) => [<dt key={k.value}>{k.label}</dt>, <dd key={`${k.value}-d`}>{k.help}</dd>])}</dl>
      </section>
    </Page>
  );
}

const LONG = ['companyAddress', 'companyBranches', 'bankDetails', 'quotationTerms', 'proformaTerms', 'bookingTerms', 'loanBanks', 'coatings'];
const SETTINGS: Array<[string, Array<[string, string, string?]>]> = [
  ['Printed on papers', [['companyName', 'Dealer name'], ['companyAddress', 'Address'], ['companyBranches', 'Other showrooms', 'One on each line'], ['companyPhone', 'Phone'], ['companyEmail', 'Email'], ['companyGstin', 'GST number'], ['companyPan', 'PAN'], ['companyState', 'State and code'], ['bankDetails', 'Bank details for payment'], ['quotationTerms', 'Quotation terms', 'One on each line'], ['proformaTerms', 'Proforma invoice terms', 'One on each line'], ['bookingTerms', 'Booking terms of sale', 'One on each line'], ['quotationValidDays', 'Quotation is valid for (days)']]],
  ['Quotation form', [['loanBanks', 'Banks for loans through us', 'One on each line'], ['coatings', 'Coatings', 'Name: price, one on each line'], ['chargeTrc', 'Charge temporary registration (TRC) from the price list']]],
  ['GST inside the car price', [['gstPercent', 'Normal cars (%)'], ['gstEvPercent', 'Electric cars (%)'], ['gstHighPercent', 'Large cars (%)'], ['gstHighModels', 'Large cars', 'Models at the higher rate, separate with commas']]],
  ['Booking', [['bookingDocuments', 'Papers needed for a booking', 'Separate with commas']]],
  ['Money rules', [['tcsEnabled', 'Add TCS'], ['tcsThreshold', 'TCS applies above (₹)'], ['tcsRatePercent', 'TCS rate (%)', 'Confirm the TCS rules with your CA'], ['panAbove', 'PAN is compulsory above (₹)'], ['cashLimit', 'Cash per booking must stay below (₹)'], ['cancellationCharge', 'Cancellation charge (₹)'], ['deliverOnBankOrder', "Deliver on the bank's delivery order, before the loan money arrives"]]],
  ['Reminders', [['firstContactMinutes', 'Meet a new customer within (minutes)'], ['stepReminderHours', 'A step is late after (hours)'], ['testDriveMinutes', 'Time kept for one test drive (minutes)'], ['customerCheckDays', 'Ask the customer about booking after (days)']]],
];
export function Settings() {
  const { data, error, reload } = useLoad<Record<string, string | number | boolean>>('/settings');
  const [saved, setSaved] = useState(false);
  if (!data) return <Page title="Settings"><Loader error={error} onRetry={reload} /></Page>;
  return (
    <Page title="Settings">
      <ActionForm label="Save settings" submit={async (f) => {
        setSaved(false);
        const values = Object.fromEntries(SETTINGS.flatMap(([, list]) => list).map(([k]) => [k, typeof data[k] === 'boolean' ? f.get(k) === 'on' : typeof data[k] === 'number' ? Number(text(f, k)) : text(f, k)]));
        await patch('/settings', { values });
        setSaved(true);
        reload();
      }}>
        {SETTINGS.map(([title, list]) => (
          <section className="card" key={title}><h2>{title}</h2>
            {list.map(([k, label, hint]) => typeof data[k] === 'boolean' ? (
              <label className="check" key={k}><input type="checkbox" name={k} defaultChecked={data[k]} /> {label}</label>
            ) : (
              <Field key={k} label={label} hint={hint}>{LONG.includes(k) ? <textarea name={k} rows={4} maxLength={6000} defaultValue={String(data[k])} /> : <input name={k} type={typeof data[k] === 'number' ? 'number' : 'text'} step="any" min={0} required={typeof data[k] === 'number'} defaultValue={String(data[k])} />}</Field>
            ))}
          </section>
        ))}
        {saved ? <p role="status">Settings saved.</p> : null}
      </ActionForm>
    </Page>
  );
}
