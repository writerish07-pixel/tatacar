import { useState } from 'react';
import { post } from '../api';
import { coloursOf, NO_COLOUR, useCatalog, type Group } from '../catalog';
import { Choice, day, Empty, Field, go, inr, isoDay, Loader, Page, Pager, Problem, SheetButton, Tabs, Tag, text, useAction, useLoad, useUser, whatsapp, when, words, carName } from '../ui';
import { CustomerDetails, type Person } from './Customer';
import { ProformaPaper, QuotationPaper } from './Papers';

export interface QuoteLine { label: string; amount: number; group?: Group }
/** Quotations saved before sss, groups and insuranceBy existed do not have them. */
export interface Breakdown {
  exShowroom: number; discounts: QuoteLine[]; additionalDiscount: number; sss?: number; billingPrice: number; tcs: number; insuranceBy?: 'DEALER' | 'CUSTOMER' | null;
  charges: QuoteLine[]; carTotal: number; accessories: Array<{ name: string; price: number }>; accessoryTotal: number; total: number;
}

export function BillTable({ b }: { b: Breakdown }) {
  const row = (label: string, amount: number, minus = false) => <tr key={label}><td>{label}</td><td>{minus ? '− ' : ''}{inr(amount)}</td></tr>;
  const saved = b.exShowroom - b.billingPrice;
  return (
    <table className="bill">
      <tbody>
        {row('Ex-showroom price', b.exShowroom)}
        {b.discounts.map((d) => row(d.label, d.amount, true))}
        {b.additionalDiscount ? row('Additional discount', b.additionalDiscount, true) : null}
        {b.sss ? row('SSS', b.sss, true) : null}
        {saved ? <tr className="sub"><td>Price after discount</td><td>{inr(b.billingPrice)}</td></tr> : null}
        {b.charges.map((c) => row(c.label, c.amount))}
        {b.tcs ? row('TCS (tax collected at source)', b.tcs) : null}
        {b.insuranceBy === 'CUSTOMER' ? <tr><td>Insurance</td><td>Customer's own</td></tr> : null}
        {b.accessories.map((a) => row(a.name, a.price))}
        <tr className="total"><td>On-road total</td><td>{inr(b.total)}</td></tr>
      </tbody>
    </table>
  );
}

export function AccessoryPicker({ items, value, onChange }: { items: Array<{ id: string; name: string; price: string }>; value: string[]; onChange: (v: string[]) => void }) {
  if (items.length === 0) return <p className="muted">No accessories in the list yet.</p>;
  return (
    <div className="checks">
      {items.map((a) => (
        <label className="check" key={a.id}><input type="checkbox" checked={value.includes(a.id)} onChange={(e) => onChange(e.target.checked ? [...value, a.id] : value.filter((x) => x !== a.id))} /><span>{a.name}</span><small>{inr(a.price)}</small></label>
      ))}
    </div>
  );
}

export interface QuoteRow { id: string; number: number; version: number; model: string; fuel: string; variant: string; colour: string; total: string; status: string; validUntil: string; createdAt: string; createdByName: string; lead: { id: string; name: string; mobile: string; stage: string; assignedTo: { name: string } } }
const standing = (x: QuoteRow) => (x.lead.stage === 'LOST' ? 'Customer lost' : x.status === 'SUPERSEDED' ? 'Older version' : ['BOOKED', 'DELIVERED'].includes(x.lead.stage) ? words(x.lead.stage) : x.colour === NO_COLOUR ? 'Colour not decided' : x.status === 'PENDING_APPROVAL' ? 'Discount needs approval' : x.status === 'APPROVED' ? 'Ready to book' : words(x.status));
export function QuoteRows({ rows }: { rows: QuoteRow[] }) {
  return (
    <div className="rows">
      {rows.map((x) => (
        <a className="row" key={x.id} href={`#/quotations/${x.id}`}>
          <span><b>{x.lead.name}, {x.lead.mobile}</b><small>{x.model} {x.fuel} {x.variant}, {x.colour}</small><small>{when(x.createdAt)} by {x.createdByName}{x.lead.assignedTo.name === x.createdByName ? '' : `. With ${x.lead.assignedTo.name}`}. Valid until {day(x.validUntil)}</small></span>
          <span className="right"><b>{inr(x.total)}</b><small>{standing(x)}</small></span>
        </a>
      ))}
    </div>
  );
}
/** Type the customer's mobile, open the quotation, book. */
export function Quotations({ start = 'open' }: { start?: string }) {
  const [q, setQ] = useState('');
  const [view, setView] = useState(start);
  const [page, setPage] = useState(1);
  const { data, meta, error, reload } = useLoad<QuoteRow[]>(`/quotations?page=${page}&view=${view}&q=${encodeURIComponent(q)}`);
  return (
    <Page title="Quotations" action={<a className="btn main" href="#/leads/new/quote">New quotation</a>}>
      <input className="search" type="search" inputMode="tel" placeholder="Customer mobile or name" aria-label="Search quotations by mobile or name" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      <Tabs value={view} onChange={(v) => { setView(v); setPage(1); }} tabs={[['open', 'Open'], ['incomplete', 'Incomplete'], ['today', 'Made today'], ['all', 'All records']]} />
      {!data ? <Loader error={error} onRetry={reload} /> : data.length === 0 ? <Empty>{q ? 'No saved quotation for this customer.' : view === 'today' ? 'No quotation made today.' : view === 'incomplete' ? 'No quotation is waiting for a colour.' : 'No saved quotations. Press New quotation to make the first one.'}</Empty> : <QuoteRows rows={data} />}
      <Pager page={page} meta={meta} onPage={setPage} />
    </Page>
  );
}

export interface Company {
  companyName: string; companyAddress: string; companyPhone: string; companyEmail: string; companyGstin: string; companyPan: string; companyState: string; companyBranches: string; bankDetails: string;
  quotationTerms: string; proformaTerms: string; bookingTerms: string; cancellationCharge: number; gstPercent: number; gstEvPercent: number; gstHighPercent: number; gstHighModels: string;
}
export interface Finance { by: 'SHOWROOM' | 'OWN_BANK'; bank: string; amount?: number; months?: number; rate?: number }
export interface Quotation {
  id: string; number: number; version: number; model: string; fuel: string; variant: string; colour: string; modelYear: number; breakdown: Breakdown; additionalDiscount: string; status: string; validUntil: string;
  choices: { chosenCodes: string[]; additionalDiscount: number; sss?: number; accessoryIds: string[] } | null; finance: Finance | null;
  createdAt: string; createdById: string; createdByName: string; decidedByName: string | null; decisionNote: string | null; settings: Company;
  bookings: Array<{ id: string; number: number; steps: Array<{ status: string }>; unit: { vin: string; engineNo: string | null } | null }>;
  lead: Person & { mobile: string; stage: string; assignedTo: { name: string } };
}

export function QuotationPage({ id }: { id: string }) {
  const user = useUser();
  const { data: q, error, reload } = useLoad<Quotation>(`/quotations/${id}`);
  const act = useAction();
  const [mode, setMode] = useState('');
  const [paper, setPaper] = useState('quotation');
  if (!q) return <Page title="Quotation"><Loader error={error} onRetry={reload} /></Page>;
  const pending = q.status === 'PENDING_APPROVAL';
  const boss = ['OWNER', 'GM'].includes(user.role);
  const booking = q.bookings[0];
  const sent = pending && booking?.steps[0]?.status === 'READY';
  const canDecide = sent && (boss || (['EV_MANAGER', 'PV_MANAGER', 'TL'].includes(user.role) && q.createdById !== user.id));
  const usable = q.status === 'APPROVED' || pending;
  const seller = ['OWNER', 'GM', 'EV_MANAGER', 'PV_MANAGER', 'TL', 'SALES'].includes(user.role);
  const b = q.breakdown;
  const pay = mode || (q.finance ? 'LOAN' : 'OWN_FUNDS');
  const undecided = q.colour === NO_COLOUR;
  const line = (label: string, amount: number) => (amount ? `${label}: ${inr(amount)}` : '');
  const message = [
    `Hello ${q.lead.name},`, `Your quotation ${q.number} from ${q.settings.companyName}:`, `*${carName(q)}*`, `${q.fuel}, ${q.modelYear}${undecided ? '' : `, ${q.colour}`}`, '',
    line('Ex-showroom', b.exShowroom), b.billingPrice < b.exShowroom ? `Your discount: − ${inr(b.exShowroom - b.billingPrice)}` : '', ...b.charges.map((c) => line(c.label, c.amount)), line('TCS', b.tcs), line('Accessories', b.accessoryTotal),
    `*On-road price: ${inr(b.total)}*`, '', `Valid until ${day(q.validUntil)}.`, pending ? 'The discount is subject to final approval at booking.' : '', `${user.name}, ${q.settings.companyPhone}`.replace(/, $/, ''),
  ].filter((x, i, a) => x || (i > 0 && a[i - 1])).join('\n');
  return (
    <Page title={`Quotation ${q.number}`} back={`#/leads/${q.lead.id}`} action={<Tag value={q.status} />}>
      {canDecide ? (
        <section className="card notice-card">
          <p><b>{q.createdByName}</b> asks for {inr(q.additionalDiscount)} extra discount for {q.lead.name}. The customer's papers are in. <a href={`#/bookings/${booking.id}`}>See booking {booking.number}</a></p>
          <Problem text={act.error} />
          <div className="actions">
            <button className="btn main" disabled={act.busy} onClick={() => void act.run(() => post(`/quotations/${id}/decision`, { approve: true }).then(reload))}>Approve {inr(q.additionalDiscount)}</button>
            <SheetButton label="Refuse" save="Refuse" saveTone="danger" submit={(f) => post(`/quotations/${id}/decision`, { approve: false, note: text(f, 'note') }).then(reload)}><Field label="Reason"><input name="note" required /></Field></SheetButton>
          </div>
        </section>
      ) : pending ? <p className="notice">{sent ? 'Waiting for approval of' : 'Needs approval:'} {inr(q.additionalDiscount)} extra discount{sent ? '.' : '. It goes for approval once the customer books and the papers are in.'}</p> : null}
      {q.decisionNote ? <p className="notice">{q.decidedByName}: {q.decisionNote}</p> : null}
      {usable ? (
        <div className="actions noprint">
          <a className="btn" target="_blank" rel="noreferrer" href={whatsapp(q.lead.mobile, message)}>Send on WhatsApp</a>
          <button className="btn" disabled={paper === 'proforma' && pending} onClick={() => window.print()}>Print or save PDF</button>
          {seller ? <CustomerDetails lead={q.lead} onSaved={reload} /> : null}
          {seller && !booking && !['BOOKED', 'LOST', 'DELIVERED'].includes(q.lead.stage) ? <a className="btn" href={`#/leads/${q.lead.id}/quote/${id}`}>Change quotation</a> : null}
          {booking ? <a className="btn main" href={`#/bookings/${booking.id}`}>Open booking {booking.number}</a> : null}
          {seller && !booking && !['LOST', 'DELIVERED'].includes(q.lead.stage) ? (
            <SheetButton label="Book now" tone="main" title={`Book for ${q.lead.name}`} save="Book and add papers" submit={async (f) => { const r = await post<{ id: string }>('/bookings', { quotationId: id, purchaseMode: pay, promisedDate: text(f, 'date') || undefined, colour: text(f, 'colour') || undefined, deliveryPlace: text(f, 'place') || undefined, instructions: text(f, 'instructions') || undefined }); go(`#/bookings/${r.id}`); }}>
              {undecided ? <BookColour q={q} /> : null}
              <Choice label="How will they pay?" value={pay} onChange={setMode} options={[{ value: 'OWN_FUNDS', label: 'Own money' }, { value: 'LOAN', label: 'Bank loan' }]} />
              <Field label="Delivery date promised" hint="Leave empty if not promised"><input type="date" name="date" min={isoDay()} /></Field>
              <PlaceField />
              <Field label="Special instructions"><input name="instructions" maxLength={500} /></Field>
              <p className="muted">Next: add the customer's papers{pending ? ', get the discount approved' : ''}, then upload the payment proof. The car is held once Accounts confirms the money.</p>
            </SheetButton>
          ) : null}
        </div>
      ) : null}
      <div className="noprint"><Tabs value={paper} onChange={setPaper} tabs={[['quotation', 'Quotation'], ['proforma', 'Proforma invoice']]} /></div>
      {paper === 'quotation' ? <QuotationPaper q={q} /> : pending ? <Empty>The proforma invoice opens once the extra discount is approved, because a bank relies on its price.</Empty> : <ProformaPaper q={q} />}
    </Page>
  );
}

function BookColour({ q }: { q: Quotation }) {
  const { data, error, reload } = useCatalog();
  if (!data) return <Loader error={error} onRetry={reload} />;
  const colours = coloursOf(data, q);
  return (
    <Field label="Colour" hint={colours.length ? undefined : 'No colours are listed for this variant. Write the exact name.'}>
      {colours.length ? <select name="colour" required defaultValue=""><option value="" disabled>Choose</option>{colours.map((c) => <option key={c.colour} value={c.colour}>{c.colour} ({c.free ? `${c.free} free` : 'waiting list'})</option>)}</select> : <input name="colour" required minLength={2} maxLength={80} />}
    </Field>
  );
}

function PlaceField() {
  const { data } = useCatalog();
  if (!data?.showrooms.length) return <Field label="Delivery place"><input name="place" maxLength={120} /></Field>;
  return <Field label="Delivery place"><select name="place" defaultValue={data.showrooms[0].slice(0, 120)}>{data.showrooms.map((x) => <option key={x} value={x.slice(0, 120)}>{x}</option>)}</select></Field>;
}
