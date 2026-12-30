import { useEffect, useMemo, useState } from 'react';
import { post } from '../api';
import { eq, uniq, useCatalog } from '../catalog';
import { Choice, day, Empty, Field, go, inr, isoDay, Loader, Page, Pager, Problem, SheetButton, Tag, text, useAction, useLoad, useUser, whatsapp } from '../ui';

export interface Breakdown {
  exShowroom: number; discounts: Array<{ label: string; amount: number }>; additionalDiscount: number; billingPrice: number; tcs: number;
  charges: Array<{ label: string; amount: number }>; carTotal: number; accessories: Array<{ name: string; price: number }>; accessoryTotal: number; total: number;
}

export function BillTable({ b }: { b: Breakdown }) {
  const row = (label: string, amount: number, minus = false) => <tr key={label}><td>{label}</td><td>{minus ? '− ' : ''}{inr(amount)}</td></tr>;
  const saved = b.discounts.reduce((s, d) => s + d.amount, 0) + b.additionalDiscount;
  return (
    <table className="bill">
      <tbody>
        {row('Ex-showroom price', b.exShowroom)}
        {b.discounts.map((d) => row(d.label, d.amount, true))}
        {b.additionalDiscount ? row('Additional discount', b.additionalDiscount, true) : null}
        {saved ? <tr className="sub"><td>Price after discount</td><td>{inr(b.billingPrice)}</td></tr> : null}
        {b.charges.map((c) => row(c.label, c.amount))}
        {b.tcs ? row('TCS (tax collected at source)', b.tcs) : null}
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

export function QuoteBuilder({ leadId }: { leadId: string }) {
  const lead = useLoad<{ name: string; model: string; fuel: string }>(`/leads/${leadId}`);
  const cat = useCatalog();
  const [car, setCar] = useState('');
  const [priceId, setPriceId] = useState('');
  const [colour, setColour] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [extra, setExtra] = useState('');
  const [accs, setAccs] = useState<string[]>([]);
  const [preview, setPreview] = useState<{ key: string; bill: Breakdown | null; error: string }>({ key: '', bill: null, error: '' });
  const save = useAction();

  const body = useMemo(() => ({ priceListId: priceId, colour: colour.trim(), chosenCodes: codes, additionalDiscount: Number(extra || 0), accessoryIds: accs }), [priceId, colour, codes, extra, accs]);
  const key = priceId ? JSON.stringify({ ...body, colour: 'any' }) : '';
  useEffect(() => {
    if (!key) return;
    let stale = false;
    const t = window.setTimeout(() => {
      post<Breakdown>('/quotations/preview', JSON.parse(key)).then(
        (bill) => { if (!stale) setPreview({ key, bill, error: '' }); },
        (e: Error) => { if (!stale) setPreview({ key, bill: null, error: e.message }); },
      );
    }, 200);
    return () => { stale = true; window.clearTimeout(t); };
  }, [key]);

  if (!lead.data || !cat.data) return <Page title="Quotation" back={`#/leads/${leadId}`}><Loader error={lead.error || cat.error} onRetry={() => { lead.reload(); cat.reload(); }} /></Page>;
  const { prices, stock, accessories } = cat.data;
  const back = `#/leads/${leadId}`;
  if (prices.length === 0) return <Page title="Quotation" back={back}><Empty>There is no price list yet. The GM must upload it in Upload lists.</Empty></Page>;

  const cars = uniq(prices.map((p) => `${p.model} | ${p.fuel}`));
  const picked = car || cars.find((c) => eq(c, `${lead.data!.model} | ${lead.data!.fuel}`)) || '';
  const variants = prices.filter((p) => eq(`${p.model} | ${p.fuel}`, picked));
  const item = prices.find((p) => p.id === priceId);
  const units = item ? stock.filter((s) => eq(s.model, item.model) && eq(s.fuel, item.fuel) && eq(s.variant, item.variant) && s.modelYear === item.modelYear) : [];
  const colours = uniq(units.map((u) => u.colour));
  const free = (c: string) => units.filter((u) => eq(u.colour, c) && u.status === 'AVAILABLE').reduce((n, u) => n + u.count, 0);
  const optional = item?.lines.filter((l) => l.optional || l.kind === 'DISCOUNT') ?? [];
  const toggle = (code: string, on: boolean) => setCodes(on ? [...codes, code] : codes.filter((c) => c !== code));
  const bill = preview.key === key ? preview.bill : null;

  return (
    <Page title={`Quotation for ${lead.data.name}`} back={back}>
      <div className="cols">
        <section className="card">
          <Choice label="Car" value={picked} onChange={(v) => { setCar(v); setPriceId(''); setColour(''); setCodes([]); }} options={cars.map((c) => ({ value: c, label: c.replace(' | ', ' ') }))} />
          <Choice label="Variant" value={priceId} onChange={(v) => { setPriceId(v); setColour(''); setCodes([]); }} options={variants.map((v) => ({ value: v.id, label: v.variant, note: `${v.modelYear}, ${inr(v.exShowroom)}` }))} />
          {item ? (
            <>
              {colours.length ? <Choice label="Colour" value={colour} onChange={setColour} options={colours.map((c) => ({ value: c, label: c, note: free(c) ? `${free(c)} free` : 'Waiting list' }))} /> : null}
              <Field label={colours.length ? 'Another colour' : 'Colour'} hint="A colour not in stock goes on the waiting list"><input value={colour} onChange={(e) => setColour(e.target.value)} maxLength={80} /></Field>
              {(['DISCOUNT', 'CHARGE'] as const).map((kind) => {
                const lines = optional.filter((l) => l.kind === kind);
                return lines.length ? (
                  <fieldset className="field" key={kind}><legend>{kind === 'DISCOUNT' ? 'Scheme discounts' : 'Optional extras'}</legend>
                    <div className="checks">{lines.map((l) => <label className="check" key={l.code}><input type="checkbox" checked={codes.includes(l.code)} onChange={(e) => toggle(l.code, e.target.checked)} /><span>{l.label}</span><small>{inr(l.amount)}</small></label>)}</div>
                  </fieldset>
                ) : null;
              })}
              <Field label="Extra discount" hint="Above your limit, it goes for approval when the customer books"><input inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value.replace(/[^\d.]/g, ''))} /></Field>
              <fieldset className="field"><legend>Accessories</legend>
                <AccessoryPicker value={accs} onChange={setAccs} items={accessories.filter((a) => a.model === 'ALL' || eq(a.model, item.model))} />
              </fieldset>
            </>
          ) : null}
        </section>
        <section className="card sticky">
          <h2>Price</h2>
          {bill ? <BillTable b={bill} /> : <p className="muted">{priceId ? preview.error || 'Calculating…' : 'Choose a variant to see the price.'}</p>}
          <Problem text={save.error} />
          <button className="btn main wide" disabled={!bill || colour.trim().length < 2 || save.busy} onClick={() => void save.run(async () => { const q = await post<{ id: string }>(`/leads/${leadId}/quotations`, body); go(`#/quotations/${q.id}`); })}>{save.busy ? 'Saving…' : 'Save quotation'}</button>
          {bill && colour.trim().length < 2 ? <p className="muted">Choose a colour to save.</p> : null}
        </section>
      </div>
    </Page>
  );
}

interface QuoteRow { id: string; number: number; version: number; model: string; fuel: string; variant: string; colour: string; total: string; status: string; validUntil: string; createdAt: string; lead: { id: string; name: string; mobile: string; stage: string; assignedTo: { name: string } } }
/** Type the customer's mobile, open the quotation, book. */
export function Quotations() {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const { data, meta, error, reload } = useLoad<QuoteRow[]>(`/quotations?page=${page}&q=${encodeURIComponent(q)}`);
  return (
    <Page title="Quotations">
      <input className="search" type="search" inputMode="tel" placeholder="Customer mobile or name" aria-label="Search quotations by mobile or name" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      {!data ? <Loader error={error} onRetry={reload} /> : data.length === 0 ? <Empty>{q ? 'No saved quotation for this customer.' : 'No saved quotations. Make one from the customer\'s enquiry.'}</Empty> : (
        <div className="rows">
          {data.map((x) => (
            <a className="row" key={x.id} href={`#/quotations/${x.id}`}>
              <span><b>{x.lead.name}, {x.lead.mobile}</b><small>{x.model} {x.fuel} {x.variant}, {x.colour}</small><small>{day(x.createdAt)}, valid until {day(x.validUntil)}. {x.lead.assignedTo.name}</small></span>
              <span className="right"><b>{inr(x.total)}</b><small>{x.status === 'PENDING_APPROVAL' ? 'Discount needs approval' : 'Ready to book'}</small></span>
            </a>
          ))}
        </div>
      )}
      <Pager page={page} meta={meta} onPage={setPage} />
    </Page>
  );
}

export interface Company { companyName: string; companyAddress: string; companyPhone: string; companyGstin: string; bankDetails: string; quotationTerms: string; cancellationCharge: number }
export function Letterhead({ s, title, right }: { s: Company; title: string; right: string[] }) {
  return (
    <header className="letterhead">
      <div><strong>{s.companyName}</strong>{[s.companyAddress, s.companyPhone, s.companyGstin && `GSTIN ${s.companyGstin}`].filter(Boolean).map((l) => <span key={l}>{l}</span>)}</div>
      <div><b>{title}</b>{right.map((r) => <span key={r}>{r}</span>)}</div>
    </header>
  );
}

interface Quotation {
  id: string; number: number; version: number; model: string; fuel: string; variant: string; colour: string; modelYear: number; breakdown: Breakdown; additionalDiscount: string; status: string; validUntil: string;
  createdAt: string; createdById: string; createdByName: string; decidedByName: string | null; decisionNote: string | null; settings: Company;
  bookings: Array<{ id: string; number: number; steps: Array<{ status: string }> }>;
  lead: { id: string; name: string; mobile: string; stage: string; address: string | null; assignedTo: { name: string } };
}

export function QuotationPage({ id }: { id: string }) {
  const user = useUser();
  const { data: q, error, reload } = useLoad<Quotation>(`/quotations/${id}`);
  const act = useAction();
  const [mode, setMode] = useState('OWN_FUNDS');
  if (!q) return <Page title="Quotation"><Loader error={error} onRetry={reload} /></Page>;
  const pending = q.status === 'PENDING_APPROVAL';
  const boss = ['OWNER', 'GM'].includes(user.role);
  const booking = q.bookings[0];
  const sent = pending && booking?.steps[0]?.status === 'READY';
  const canDecide = sent && (boss || (['EV_MANAGER', 'PV_MANAGER', 'TL'].includes(user.role) && q.createdById !== user.id));
  const usable = q.status === 'APPROVED' || pending;
  const seller = ['OWNER', 'GM', 'EV_MANAGER', 'PV_MANAGER', 'TL', 'SALES'].includes(user.role);
  const b = q.breakdown;
  const message = [
    `Hello ${q.lead.name},`, `Your quotation from ${q.settings.companyName}:`, `${q.model} ${q.variant} ${q.fuel}, ${q.colour}`, `Ex-showroom: ${inr(b.exShowroom)}`,
    b.billingPrice < b.exShowroom ? `Your discount: ${inr(b.exShowroom - b.billingPrice)}` : '', `On-road total: ${inr(b.total)}`, `Valid until ${day(q.validUntil)}.`, pending ? 'The discount is subject to final approval at booking.' : '', user.name,
  ].filter(Boolean).join('\n');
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
      ) : pending ? <p className="notice">{sent ? 'Waiting for approval of' : 'Above your limit:'} {inr(q.additionalDiscount)} extra discount{sent ? '.' : '. It goes for approval once the customer books and the papers are in.'}</p> : null}
      {q.decisionNote ? <p className="notice">{q.decidedByName}: {q.decisionNote}</p> : null}
      {usable ? (
        <div className="actions noprint">
          <a className="btn" target="_blank" rel="noreferrer" href={whatsapp(q.lead.mobile, message)}>Send on WhatsApp</a>
          <button className="btn" onClick={() => window.print()}>Print or save PDF</button>
          {booking ? <a className="btn main" href={`#/bookings/${booking.id}`}>Open booking {booking.number}</a> : null}
          {seller && !booking && !['LOST', 'DELIVERED'].includes(q.lead.stage) ? (
            <SheetButton label="Book now" tone="main" title={`Book for ${q.lead.name}`} save="Book and add papers" submit={async (f) => { const r = await post<{ id: string }>('/bookings', { quotationId: id, purchaseMode: mode, promisedDate: text(f, 'date') || undefined }); go(`#/bookings/${r.id}`); }}>
              <Choice label="How will they pay?" value={mode} onChange={setMode} options={[{ value: 'OWN_FUNDS', label: 'Own money' }, { value: 'LOAN', label: 'Bank loan' }]} />
              <Field label="Delivery date promised" hint="Leave empty if not promised"><input type="date" name="date" min={isoDay()} /></Field>
              <p className="muted">Next: add the customer's papers{pending ? ', get the discount approved' : ''}, then upload the payment proof. The car is held once Accounts confirms the money.</p>
            </SheetButton>
          ) : null}
        </div>
      ) : null}
      <article className="paper">
        <Letterhead s={q.settings} title="Quotation" right={[`No. ${q.number}, version ${q.version}`, day(q.createdAt), `Valid until ${day(q.validUntil)}`]} />
        <div className="two"><div><small>For</small><b>{q.lead.name}</b><span>{q.lead.mobile}</span><span>{q.lead.address}</span></div><div><small>Car</small><b>{q.model} {q.variant}</b><span>{q.fuel}, {q.colour}, {q.modelYear}</span></div></div>
        <BillTable b={b} />
        {q.settings.bankDetails ? <p className="pre"><b>Pay to</b> {q.settings.bankDetails}</p> : null}
        <p className="pre fine">{q.settings.quotationTerms}</p>
        {pending ? <p className="fine">The additional discount is subject to final approval at booking.</p> : null}
        <p className="fine">Prepared by {q.createdByName}</p>
      </article>
    </Page>
  );
}
