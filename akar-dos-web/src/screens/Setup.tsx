import { useState } from 'react';
import readXlsxFile from 'read-excel-file/browser';
import { patch, post, type Role } from '../api';
import { ActionForm, Choice, Field, Loader, Page, Problem, Sheet, Tag, text, useAction, useLoad, useUser, roleName } from '../ui';

const ROLES: Role[] = ['OWNER', 'GM', 'EV_MANAGER', 'PV_MANAGER', 'TL', 'SALES', 'RECEPTION', 'TD_COORDINATOR', 'CASHIER_MANAGER', 'ACCOUNTS_MANAGER', 'FINANCE_MANAGER', 'ACCESSORIES_MANAGER', 'PDI_MANAGER', 'INSURANCE_EXEC', 'RTO_EXEC', 'CRM_EXEC'];
interface Person { id: string; salesTeamId: string; name: string; role: Role; vehicleType: string; teamLeaderId: string | null; discountCap: string | null; status: string }

export function Staff() {
  const me = useUser();
  const { data, error, reload } = useLoad<Person[]>('/users?pageSize=100&sortOrder=asc');
  const [edit, setEdit] = useState<Person | 'new' | null>(null);
  if (!data) return <Page title="Staff"><Loader error={error} onRetry={reload} /></Page>;
  const p = edit === 'new' ? null : edit;
  const leaders = data.filter((x) => x.role === 'TL');
  return (
    <Page title="Staff" action={<button className="btn main" onClick={() => setEdit('new')}>Add person</button>}>
      <p className="muted">Give every person their own login, so the record shows who did what.</p>
      <div className="rows">
        {data.map((x) => (
          <button className="row" key={x.id} onClick={() => setEdit(x)}>
            <span><b>{x.name}</b><small>{x.salesTeamId}, {roleName(x.role)}{x.teamLeaderId ? `, team of ${leaders.find((l) => l.id === x.teamLeaderId)?.name ?? ''}` : ''}</small></span>
            <span className="right">{x.status !== 'ACTIVE' ? <Tag value={x.status} /> : null}{['TL', 'SALES', 'EV_MANAGER', 'PV_MANAGER'].includes(x.role) ? <small>Extra discount up to ₹{Number(x.discountCap ?? 0).toLocaleString('en-IN')}</small> : null}</span>
          </button>
        ))}
      </div>
      {edit ? (
        <Sheet key={p?.id ?? 'new'} title={p ? p.name : 'Add person'} onClose={() => setEdit(null)}>
          <ActionForm label="Save" submit={async (f) => {
            const body = { name: text(f, 'name'), role: text(f, 'role'), vehicleType: text(f, 'type'), teamLeaderId: text(f, 'leader') || (p ? null : undefined), discountCap: Number(text(f, 'cap') || 0), ...(text(f, 'password') ? { password: text(f, 'password') } : {}) };
            if (p) await patch(`/users/${p.id}`, { ...body, status: text(f, 'status') });
            else await post('/users', { ...body, salesTeamId: text(f, 'login').toUpperCase() });
            setEdit(null);
            reload();
          }}>
            <Field label="Name"><input name="name" required minLength={2} defaultValue={p?.name} /></Field>
            {!p ? <Field label="Login ID" hint="Letters, digits and _ only, like RAVI_01"><input name="login" required pattern="[A-Za-z0-9_]{3,64}" /></Field> : null}
            <Field label="Job"><select name="role" defaultValue={p?.role ?? 'SALES'}>{ROLES.filter((r) => r !== 'OWNER' || me.role === 'OWNER' || p?.role === 'OWNER').map((r) => <option key={r} value={r}>{roleName(r)}</option>)}</select></Field>
            <Field label="Sells"><select name="type" defaultValue={p?.vehicleType ?? 'ALL'}><option value="ALL">EV and PV</option><option value="EV">EV</option><option value="PV">PV</option></select></Field>
            <Field label="Team leader"><select name="leader" defaultValue={p?.teamLeaderId ?? ''}><option value="">None</option>{leaders.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
            <Field label="Extra discount limit (₹)" hint="They can give or approve up to this without asking. 0 means always ask."><input name="cap" type="number" min={0} defaultValue={Number(p?.discountCap ?? 0)} /></Field>
            <Field label={p ? 'New password' : 'First password'} hint={p ? 'Leave empty to keep the old one' : 'At least 8 characters'}><input name="password" type="text" autoComplete="off" minLength={8} maxLength={72} required={!p} /></Field>
            {p ? <Field label="Login"><select name="status" defaultValue={p.status}><option value="ACTIVE">Working</option><option value="INACTIVE">Switched off</option></select></Field> : null}
          </ActionForm>
        </Sheet>
      ) : null}
    </Page>
  );
}

type Cell = string | number | boolean | null;
const KINDS: Array<{ value: string; label: string; columns: string[]; sample: string[]; help: string }> = [
  { value: 'prices', label: 'Price list', columns: ['Model', 'Fuel', 'Variant', 'Year', 'Ex-Showroom', 'Discount: Consumer', 'Discount: Exchange', 'Charge: Road tax', 'Charge: Insurance', 'Optional: Extended warranty'], sample: ['Nexon', 'Petrol', 'Example variant', '2026', '1000000', '20000', '15000', '90000', '45000', '12000'], help: 'Start a column name with "Discount:", "Charge:" or "Optional:" and it appears in quotations by that name. Uploading again updates the prices.' },
  { value: 'stock', label: 'Stock', columns: ['Chassis No', 'Model', 'Fuel', 'Variant', 'Colour', 'Year', 'Stock Date', 'Status', 'Location', 'Key No'], sample: ['MAT000000EXAMPLE1', 'Nexon', 'Petrol', 'Example variant', 'White', '2026', '31/12/2026', 'Available', 'Yard A', 'K-12'], help: 'Status can be Available, Demo, Transit or Blocked. Free cars go to waiting customers at once. Cars missing from the file are left as they are.' },
  { value: 'accessories', label: 'Accessories', columns: ['Name', 'Model', 'Price'], sample: ['Floor mats', 'ALL', '2500'], help: 'Use ALL when it fits every model.' },
  { value: 'staff', label: 'Staff', columns: ['Login ID', 'Name', 'Role', 'Vehicle Type', 'Team Leader', 'Discount Limit', 'Password'], sample: ['RAVI_01', 'Example Name', 'SALES', 'PV', '', '0', ''], help: `Put team leaders above their team. Jobs: ${ROLES.join(', ')}.` },
  { value: 'leads', label: 'Enquiries', columns: ['Name', 'Mobile', 'Model', 'Fuel', 'Source', 'Address', 'Salesperson'], sample: ['Example Customer', '9000000000', 'Nexon', 'Petrol', 'Company lead', 'Vaishali Nagar', ''], help: 'Leave Salesperson empty to share them out in turn. Numbers that already have an open enquiry are skipped.' },
];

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
async function readFile(file: File): Promise<Array<Record<string, Cell>>> {
  if (!/\.(csv|xlsx)$/i.test(file.name)) throw new Error('Choose an Excel (.xlsx) or CSV file. Save an old .xls file as .xlsx first.');
  const table: unknown[][] = /\.csv$/i.test(file.name) ? parseCsv(await file.text()) : ((await readXlsxFile(file)) as unknown as Array<{ data: unknown[][] }>)[0].data;
  const [head, ...body] = table;
  const names = head.map((h) => String(h ?? '').trim());
  const cell = (v: unknown): Cell => (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'number' || typeof v === 'boolean' ? v : v === null || v === undefined ? null : String(v));
  return body.map((r) => Object.fromEntries(names.map((n, i) => [n, cell(r[i])] as const).filter(([n]) => n)));
}

export function Imports() {
  const [kind, setKind] = useState('prices');
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<{ added: number; updated: number; errors: Array<{ row: number; message: string }> } | null>(null);
  const act = useAction();
  const k = KINDS.find((x) => x.value === kind)!;
  const sample = () => {
    const url = URL.createObjectURL(new Blob([`${k.columns.join(',')}\n${k.sample.join(',')}\n`], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${k.value}-sample.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Page title="Upload lists">
      <section className="card">
        <Choice label="Which list?" value={kind} onChange={(v) => { setKind(v); setResult(null); setFile(null); }} options={KINDS.map(({ value, label }) => ({ value, label }))} />
        <p>{k.help}</p>
        <p className="muted">Columns: {k.columns.join(', ')}</p>
        <button className="btn" onClick={sample}>Download sample file</button>
        <Field label="Excel or CSV file"><input key={kind} type="file" accept=".xlsx,.csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); }} /></Field>
        <Problem text={act.error} />
        <button className="btn main" disabled={!file || act.busy} onClick={() => void act.run(async () => {
          const rows = await readFile(file!);
          if (rows.length === 0) throw new Error('The file has no rows under the headings');
          if (rows.length > 5000) throw new Error('Upload at most 5,000 rows at a time');
          setResult(await post(`/import/${kind}`, { rows }));
        })}>{act.busy ? 'Uploading…' : 'Upload'}</button>
        {result ? (
          <div role="status">
            <p><b>{result.added} added, {result.updated} updated{result.errors.length ? `, ${result.errors.length} not taken` : ''}.</b></p>
            {result.errors.length ? <div className="scroll"><table className="data"><thead><tr><th>Row</th><th>Problem</th></tr></thead><tbody>{result.errors.slice(0, 200).map((e) => <tr key={e.row}><td>{e.row}</td><td>{e.message}</td></tr>)}</tbody></table></div> : null}
          </div>
        ) : null}
      </section>
    </Page>
  );
}

const SETTINGS: Array<[string, Array<[string, string, string?]>]> = [
  ['Printed on papers', [['companyName', 'Dealer name'], ['companyAddress', 'Address'], ['companyPhone', 'Phone'], ['companyGstin', 'GST number'], ['bankDetails', 'Bank details for payment'], ['quotationTerms', 'Terms'], ['quotationValidDays', 'Quotation is valid for (days)']]],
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
              <Field key={k} label={label} hint={hint}>{['bankDetails', 'quotationTerms', 'companyAddress'].includes(k) ? <textarea name={k} rows={3} maxLength={2000} defaultValue={String(data[k])} /> : <input name={k} type={typeof data[k] === 'number' ? 'number' : 'text'} step="any" min={0} required={typeof data[k] === 'number'} defaultValue={String(data[k])} />}</Field>
            ))}
          </section>
        ))}
        {saved ? <p role="status">Settings saved.</p> : null}
      </ActionForm>
    </Page>
  );
}
