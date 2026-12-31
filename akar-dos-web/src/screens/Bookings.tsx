import { useState } from 'react';
import { post } from '../api';
import { accessoriesFor, eq, useCatalog } from '../catalog';
import { ActionForm, Choice, day, Empty, Field, inr, rupeesInWords, Loader, Page, Pager, Sheet, SheetButton, Tabs, Tag, text, useAction, useLoad, useUser, whatsapp, when, words, roleName, Problem, carName } from '../ui';
import { ColourField } from '../cascade';
import { Documents, FilePicker, Preview, ViewFile, type Doc } from '../files';
import { CustomerDetails, type Person } from './Customer';
import { BookingPaper, PaperPage } from './Papers';
import { AccessoryPicker, BillTable, type Breakdown, type Company, type Finance } from './Quotations';

interface Row { id: string; number: number; model: string; variant: string; colour: string; status: string; total: number; paid: number; cancelAskedAt: string | null; lead: { name: string }; sales: { name: string }; unit: { vin: string } | null; waitingOn: string[]; createdAt: string }

export function Bookings({ start = 'active' }: { start?: string }) {
  const [view, setView] = useState(start);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const { data, meta, error, reload } = useLoad<Row[]>(`/bookings?view=${view}&page=${page}&q=${encodeURIComponent(q)}`);
  return (
    <Page title="Bookings">
      <input className="search" type="search" placeholder="Name, mobile, chassis or booking number" aria-label="Search bookings" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      <Tabs value={view} onChange={(v) => { setView(v); setPage(1); }} tabs={[['active', 'Running'], ['sales', 'Papers or payment'], ['waiting', 'Waiting for car'], ['delivered', 'Delivered'], ['cancelled', 'Cancelled']]} />
      {!data ? <Loader error={error} onRetry={reload} /> : data.length === 0 ? <Empty>No bookings here.</Empty> : (
        <div className="rows">
          {data.map((b) => (
            <a key={b.id} className="row" href={`#/bookings/${b.id}`}>
              <span><b>{b.lead.name}</b><small>{b.number}, {carName(b)}, {b.colour}. By {b.sales.name}</small>{b.status === 'ACTIVE' ? <small>Now: {b.cancelAskedAt ? 'Cancellation asked' : b.waitingOn.join(', ')}</small> : null}</span>
              <span className="right">{b.status === 'ACTIVE' ? <Tag value={b.unit ? 'ALLOCATED' : 'WAITING'} /> : <Tag value={b.status} />}<small>{inr(b.paid)} of {inr(b.total)}</small></span>
            </a>
          ))}
        </div>
      )}
      <Pager page={page} meta={meta} onPage={setPage} />
    </Page>
  );
}

interface StepField { name: string; label: string; type: 'text' | 'number' | 'check'; required: boolean; pattern?: string; hint?: string }
interface Step { code: string; label: string; status: string; roles: string[]; auto: boolean; fields: StepField[]; data: Record<string, string | number | boolean>; doneAt: string | null; doneByName: string | null; readyAt: string | null; mine: boolean }
interface Payment { id: string; receiptNo: number; amount: string; mode: string; reference: string | null; status: string; receivedByName: string; decidedByName: string | null; rejectReason: string | null; createdAt: string; proof: { id: string } | null }
export interface Booking {
  id: string; number: number; model: string; fuel: string; variant: string; colour: string; modelYear: number; status: string; purchaseMode: string; promisedDate: string | null; total: number; paid: number; balance: number;
  carTotal: string; accessoryTotal: string; accessories: Array<{ name: string; price: number }>; queuedAt: string | null; queuePlace: number | null; cancelAskedAt: string | null; cancelReason: string | null; refundDue: string | null; refundedAt: string | null; refundRef: string | null;
  createdAt: string; deliveredAt: string | null; allocatedAt: string | null; deliveryPlace: string | null; instructions: string | null; settings: Company; quotation: { id: string; breakdown: Breakdown; finance: Finance | null; status: string; additionalDiscount: string }; documents: Doc[];
  lead: Person & { mobile: string }; sales: { id: string; name: string; teamLeader: { name: string } | null };
  unit: { vin: string; engineNo: string | null; location: string | null; keyNumber: string | null; stockDate: string } | null; steps: Step[]; payments: Payment[];
}

function ProofForm({ b, done }: { b: Booking; done: () => void }) {
  const [mode, setMode] = useState('UPI');
  const [file, setFile] = useState<File | null>(null);
  return (
    <ActionForm label="Send to Accounts" submit={async (f) => {
      if (!file) throw new Error('Add the photo of the payment proof');
      const body = new FormData();
      body.set('amount', text(f, 'amount'));
      body.set('mode', mode);
      if (text(f, 'reference')) body.set('reference', text(f, 'reference'));
      body.set('file', file);
      await post(`/bookings/${b.id}/proof`, body);
      done();
    }}>
      <Field label="Amount paid"><input name="amount" type="number" min="1" step="0.01" required /></Field>
      <Choice label="How" value={mode} onChange={setMode} options={['UPI', 'BANK', 'CARD', 'CHEQUE', 'CASH'].map((m) => ({ value: m, label: modeName(m) }))} />
      {mode !== 'CASH' ? <Field label={mode === 'CHEQUE' ? 'Cheque number' : 'Reference number (UTR)'}><input name="reference" required maxLength={80} /></Field> : null}
      <p><b>Photo of the proof</b><small>UPI screenshot, bank slip, card slip or cash receipt</small></p>
      {file ? <Preview file={file} /> : null}
      <FilePicker onFile={setFile} />
    </ActionForm>
  );
}

function StepForm({ b, step, done, reload }: { b: Booking; step: Step; done: () => void; reload: () => void }) {
  const cat = useCatalog();
  const [picked, setPicked] = useState<string[] | null>(null);
  const fits = accessoriesFor(cat.data?.accessories ?? [], b);
  const items = [...fits, ...(cat.data?.accessories ?? []).filter((a) => !fits.includes(a) && eq(a.model, b.model) && b.accessories.some((x) => x.name === a.name))];
  const chosen = picked ?? items.filter((a) => b.accessories.some((x) => x.name === a.name)).map((a) => a.id);
  const list = step.code === 'ACCESSORY_ORDER';
  // Already given for the quotation, so nobody types it twice.
  const known: Record<string, string | number | undefined> = step.code === 'DOCUMENTS' ? { nameOnPapers: b.lead.name, pan: b.lead.details.pan, gstin: b.lead.details.gstin } : step.code === 'LOAN' ? { bank: b.quotation.finance?.bank, loanAmount: b.quotation.finance?.amount } : {};
  if (list && !cat.data) return <Loader error={cat.error} onRetry={cat.reload} />;
  return (
    <>
    {step.code === 'DOCUMENTS' ? <Documents leadId={b.lead.id} docs={b.documents} needed={cat.data?.bookingDocuments ?? []} canAdd onChange={reload} /> : null}
    <ActionForm label={step.code === 'DELIVERY' ? 'Issue gate pass and deliver' : step.code === 'DOCUMENTS' ? 'Submit papers' : 'Finish this step'} submit={async (f) => {
      const data: Record<string, unknown> = {};
      for (const x of step.fields) {
        const v = text(f, x.name);
        if (x.type === 'check') data[x.name] = f.get(x.name) === 'on';
        else if (x.type === 'number') data[x.name] = Number(v);
        else if (v) data[x.name] = x.name === 'pan' ? v.toUpperCase() : v;
      }
      if (list && picked) await post(`/bookings/${b.id}/accessories`, { accessoryIds: picked });
      await post(`/bookings/${b.id}/steps/${step.code}`, { data });
      done();
    }}>
      {list ? <><p className="muted">Agree the list with the customer. After this the bill is fixed.</p><AccessoryPicker items={items} value={chosen} onChange={setPicked} /></> : null}
      {step.fields.map((x) => x.type === 'check' ? (
        <label className="check" key={x.name}><input type="checkbox" name={x.name} required={x.required} defaultChecked={step.data[x.name] === true} /> {x.label}</label>
      ) : (
        <Field key={x.name} label={x.required ? x.label : `${x.label} (optional)`} hint={x.hint}>
          <input name={x.name} type={x.type === 'number' ? 'number' : 'text'} min={x.type === 'number' ? 0 : undefined} step="any" required={x.required} defaultValue={String(step.data[x.name] ?? known[x.name] ?? '')} />
        </Field>
      ))}
    </ActionForm>
    </>
  );
}

const MODES = ['UPI', 'BANK', 'CARD', 'CHEQUE', 'CASH', 'LOAN', 'EXCHANGE'];
export const modeName = (m: string) => ({ UPI: 'UPI', BANK: 'Bank transfer', LOAN: 'Money from bank loan', EXCHANGE: 'Old car value' })[m] ?? words(m);

export function BookingPage({ id }: { id: string }) {
  const user = useUser();
  const { data: b, error, reload } = useLoad<Booking>(`/bookings/${id}`);
  const [open, setOpen] = useState<Step | null>(null);
  const [proof, setProof] = useState(false);
  const [mode, setMode] = useState('UPI');
  const [paper, setPaper] = useState<'form' | 'gate' | Payment | null>(null);
  const act = useAction();
  if (!b) return <Page title="Booking" back="#/bookings"><Loader error={error} onRetry={reload} /></Page>;
  if (paper) return <Paper b={b} kind={paper} onBack={() => setPaper(null)} />;

  const is = (...r: string[]) => r.includes(user.role);
  const manager = is('OWNER', 'GM', 'EV_MANAGER', 'PV_MANAGER');
  const seller = manager || is('TL', 'SALES');
  const active = b.status === 'ACTIVE' && !b.cancelAskedAt;
  const after = (p: Promise<unknown>) => p.then(reload);
  const pdi = b.steps.find((s) => s.code === 'PDI');
  const done = b.steps.filter((s) => s.status === 'DONE').length;
  const count = b.steps.filter((s) => s.status !== 'SKIPPED').length;
  const ready = (code: string) => active && b.steps.some((s) => s.code === code && s.status === 'READY');
  const canProof = ready('BOOKING_PROOF') && seller && (user.role !== 'SALES' || b.sales.id === user.id);
  const approvedYet = b.steps.some((s) => s.code === 'APPROVAL' && s.status === 'DONE');
  const mine = b.steps.filter((s) => s.mine);
  const papers = mine.find((s) => s.code === 'DOCUMENTS');
  const unsure = b.payments.some((p) => p.status === 'RECEIVED');
  return (
    <Page title={b.lead.name} back="#/bookings" action={<Tag value={b.cancelAskedAt && b.status === 'ACTIVE' ? 'CANCELLATION_ASKED' : b.status} />}>
      {b.cancelAskedAt && b.status === 'ACTIVE' ? (
        <section className="card notice-card">
          <p>Cancellation asked: <b>{b.cancelReason}</b></p>
          {manager ? (
            <>
              <Problem text={act.error} />
              <p className="muted">Charge set by the dealer: {inr(b.settings.cancellationCharge)}. Refund: {inr(Math.max(0, b.paid - b.settings.cancellationCharge))}. The car goes to the next customer at once.</p>
              <div className="actions">
                <button className="btn danger" disabled={act.busy} onClick={() => void act.run(() => after(post(`/bookings/${id}/cancel/decision`, { approve: true })))}>Cancel the booking</button>
                <button className="btn" disabled={act.busy} onClick={() => void act.run(() => after(post(`/bookings/${id}/cancel/decision`, { approve: false })))}>Keep the booking</button>
              </div>
            </>
          ) : null}
        </section>
      ) : null}
      {b.status === 'CANCELLED' ? <p className="notice bad">Cancelled: {b.cancelReason}. {b.refundedAt ? `Refunded ${inr(b.refundDue)}, ref ${b.refundRef}.` : `Refund due ${inr(b.refundDue)}.`}</p> : null}
      {active && papers && is('SALES', 'TL') ? <section className="card notice-card"><p><b>Next: add the customer's papers.</b></p><button className="btn main" onClick={() => setOpen(papers)}>Add papers</button></section> : null}
      {ready('APPROVAL') ? <section className="card notice-card"><p>Waiting for approval of <b>{inr(b.quotation.additionalDiscount)}</b> extra discount.</p>{manager || is('TL') ? <a className="btn main" href={`#/quotations/${b.quotation.id}`}>Open the approval</a> : null}</section> : null}
      {canProof ? <section className="card notice-card"><p><b>Next: take the booking amount and upload the proof.</b> Accounts is told at once.</p><button className="btn main" onClick={() => setProof(true)}>Upload payment proof</button></section> : null}
      {active && unsure && !b.unit ? <p className="notice">Proof is with Accounts. The car is held as soon as they confirm the money.</p> : null}
      <div className="cols">
        <div>
          <section className="card">
            <p className="big">{carName(b)}</p>
            <p className="muted">Booking {b.number}, {b.fuel}, {b.colour}, {b.modelYear}. {b.purchaseMode === 'LOAN' ? 'Bank loan' : 'Own money'}. By {b.sales.name}, {day(b.createdAt)}</p>
            <dl>
              <dt>Car</dt><dd>{b.unit ? <><b>{b.unit.vin}</b>{b.unit.location ? `, ${b.unit.location}` : ''}{b.unit.keyNumber ? `, key ${b.unit.keyNumber}` : ''}</> : b.queuePlace ? `Waiting list, number ${b.queuePlace}` : b.status === 'ACTIVE' ? 'Held once Accounts confirms the first payment' : 'None'}</dd>
              {b.promisedDate ? <><dt>Promised for</dt><dd>{day(b.promisedDate)}</dd></> : null}
              <dt>Mobile</dt><dd><a href={`tel:+91${b.lead.mobile}`}>{b.lead.mobile}</a></dd>
            </dl>
            <div className="actions">
              {seller || is('ACCOUNTS_MANAGER', 'CASHIER_MANAGER') ? <button className="btn" onClick={() => setPaper('form')}>Booking form</button> : null}
              {seller ? <CustomerDetails lead={b.lead} onSaved={reload} /> : null}
              {b.status === 'DELIVERED' ? <button className="btn" onClick={() => setPaper('gate')}>Gate pass</button> : null}
              {seller ? <a className="btn" target="_blank" rel="noreferrer" href={whatsapp(b.lead.mobile, `Hello ${b.lead.name}, about your ${carName(b)}, booking ${b.number}: paid ${inr(b.paid)}, balance ${inr(b.balance)}. ${user.name}, ${b.settings.companyName}`)}>WhatsApp</a> : null}
              {seller && active && pdi?.status !== 'DONE' ? <SheetButton label="Change colour" save="Change" submit={(f) => after(post(`/bookings/${id}/colour`, { colour: text(f, 'colour') }))}><ColourField car={b} /></SheetButton> : null}
              {seller && active ? <SheetButton label="Ask to cancel" save="Send for approval" saveTone="danger" submit={(f) => after(post(`/bookings/${id}/cancel`, { reason: text(f, 'reason') }))}><Field label="Why does the customer want to cancel?"><textarea name="reason" required minLength={3} /></Field></SheetButton> : null}
            </div>
          </section>
          <section className="card">
            <h2>Money</h2>
            <div className="stats"><div><small>Total</small><b>{inr(b.total)}</b></div><div><small>Verified</small><b>{inr(b.paid)}</b></div><div><small>Balance</small><b>{inr(b.balance)}</b></div></div>
            {b.payments.map((p) => (
              <div className="line" key={p.id}><span><b>{inr(p.amount)}</b> {modeName(p.mode)} {p.reference}<small>Receipt {p.receiptNo}, {p.receivedByName}, {when(p.createdAt)}{p.rejectReason ? `. ${p.rejectReason}` : ''}</small></span><span className="right"><Tag value={p.status} />{p.proof ? <ViewFile id={p.proof.id} label="Payment proof" /> : null}{p.status !== 'REJECTED' ? <button className="btn small" onClick={() => setPaper(p)}>Receipt</button> : null}</span></div>
            ))}
            {active && approvedYet && is('OWNER', 'GM', 'CASHIER_MANAGER') ? (
              <SheetButton label="Take payment" tone="main" save="Save receipt" submit={(f) => after(post(`/bookings/${id}/payments`, { amount: Number(text(f, 'amount')), mode, reference: text(f, 'reference') || undefined }))}>
                <Field label="Amount"><input name="amount" type="number" min="1" step="0.01" required /></Field>
                <Choice label="How" value={mode} onChange={setMode} options={MODES.map((m) => ({ value: m, label: modeName(m) }))} />
                {mode !== 'CASH' ? <Field label={mode === 'EXCHANGE' ? 'Old car registration number' : mode === 'CHEQUE' ? 'Cheque number' : 'Reference number'}><input name="reference" required maxLength={80} /></Field> : null}
              </SheetButton>
            ) : null}
          </section>
          {b.documents.length ? <section className="card"><h2>Papers</h2><Documents leadId={b.lead.id} docs={b.documents} needed={[]} canAdd={false} onChange={reload} /></section> : null}
          <section className="card"><h2>Bill</h2><BillTable b={{ ...b.quotation.breakdown, accessories: b.accessories, accessoryTotal: Number(b.accessoryTotal), total: b.total }} /></section>
        </div>
        <section className="card">
          <h2>Steps to delivery <span className="muted">{done} of {count}</span></h2>
          {mine.length && active ? <p className="notice">Your turn: {mine.map((s) => s.label).join(', ')}</p> : null}
          <ol className="steps">
            {b.steps.filter((s) => s.status !== 'SKIPPED').map((s) => (
              <li key={s.code} className={s.status.toLowerCase()}>
                <div>
                  <b>{s.label}</b>
                  <small>{s.status === 'DONE' ? `${s.doneByName}, ${when(s.doneAt)}` : s.status === 'READY' ? (s.auto ? 'Waiting' : `Open with ${roleName(s.roles[0] ?? '')} since ${when(s.readyAt)}`) : 'Not started'}</small>
                  {s.status === 'DONE' ? <small className="data">{s.fields.filter((f) => f.type !== 'check' && s.data[f.name] !== undefined && s.data[f.name] !== '').map((f) => `${f.label}: ${s.data[f.name]}`).join(' · ')}</small> : null}
                </div>
                {s.mine ? <button className="btn main small" onClick={() => setOpen(s)}>Do it</button> : null}
                {s.status === 'DONE' && !s.auto && manager && active ? <SheetButton label="Reopen" tone="small" title={`Reopen: ${s.label}`} save="Reopen" submit={(f) => after(post(`/bookings/${id}/steps/${s.code}/reopen`, { reason: text(f, 'reason') }))}><Field label="Reason" hint="Every step after this one must be done again"><input name="reason" required minLength={3} /></Field></SheetButton> : null}
              </li>
            ))}
          </ol>
        </section>
      </div>
      {open ? <Sheet title={open.label} onClose={() => setOpen(null)}><StepForm b={b} step={open} reload={reload} done={() => { setOpen(null); reload(); }} /></Sheet> : null}
      {proof ? <Sheet title="Booking payment proof" onClose={() => setProof(false)}><ProofForm b={b} done={() => { setProof(false); reload(); }} /></Sheet> : null}
    </Page>
  );
}

function Paper({ b, kind, onBack }: { b: Booking; kind: 'form' | 'gate' | Payment; onBack: () => void }) {
  const step = (code: string) => b.steps.find((s) => s.code === code)?.data ?? {};
  const receipt = typeof kind === 'object' ? kind : null;
  const title = receipt ? 'Receipt' : kind === 'gate' ? 'Gate pass' : 'Booking form';
  return (
    <Page title={title} action={<div className="actions"><button className="btn" onClick={onBack}>Back</button><button className="btn main" onClick={() => window.print()}>Print or save PDF</button></div>}>
      {!receipt && kind === 'form' ? <BookingPaper b={b} /> : (
        <PaperPage s={b.settings} title={title} signs={['Customer', `For ${b.settings.companyName}`]}
          meta={receipt ? [['Receipt no.', String(receipt.receiptNo)], ['Date', day(receipt.createdAt)], ['Booking no.', String(b.number)]] : [['Booking no.', String(b.number)], ['Date', day(b.deliveredAt)]]}>
          <div className="two">
            <section className="facts"><h3>Customer</h3><b>{String(step('DOCUMENTS').nameOnPapers ?? b.lead.name)}</b><span>{b.lead.mobile}</span><span>{b.lead.address}</span></section>
            <section className="facts"><h3>Car</h3><b>{carName(b)}</b><span>{b.fuel}, {b.colour}, {b.modelYear}</span>{b.unit ? <span>Chassis {b.unit.vin}</span> : null}</section>
          </div>
          {receipt ? (
            <><div className="grand"><span>Received</span><b>{inr(receipt.amount)}</b></div><p className="in-words">{rupeesInWords(Number(receipt.amount))}</p>
              <p>{modeName(receipt.mode)}{receipt.reference ? `, reference ${receipt.reference}` : ''}, for booking {b.number}. Received by {receipt.receivedByName}.</p>
              {receipt.status !== 'VERIFIED' ? <p className="fine">Subject to the money reaching our account.</p> : null}</>
          ) : (
            <dl><dt>Registration</dt><dd>{String(step('REGISTRATION').registrationNo ?? '')}</dd><dt>Invoice</dt><dd>{String(step('INVOICE').invoiceNo ?? '')}</dd><dt>Insurance policy</dt><dd>{String(step('INSURANCE').policyNo ?? '')}</dd><dt>Handed to</dt><dd>{String(step('DELIVERY').receivedBy ?? '')}</dd><dt>Released by</dt><dd>{b.steps.find((s) => s.code === 'DELIVERY')?.doneByName}</dd></dl>
          )}
        </PaperPage>
      )}
    </Page>
  );
}
