import { useState } from 'react';
import { post } from '../api';
import { Choice, day, Empty, Field, inr, isoDay, Loader, Page, Problem, SheetButton, Tag, text, useAction, useLoad, useUser, whatsapp, when, words } from '../ui';
import { ViewFile } from '../files';
import { modeName } from './Bookings';

interface MoneyData {
  pending: Array<{ id: string; receiptNo: number; amount: string; mode: string; reference: string | null; receivedById: string; receivedByName: string; createdAt: string; proof: { id: string } | null; booking: { id: string; number: number; lead: { name: string; mobile: string } } }>;
  refunds: Array<{ id: string; number: number; refundDue: string; cancelReason: string; lead: { name: string; mobile: string } }>;
  unmatched: Array<{ id: string; amount: string; mode: string; reference: string; payerName: string | null; mobile: string | null; receivedOn: string; maybe: Array<{ id: string; name: string; stage: string; assignedTo: { name: string }; bookings: Array<{ id: string; number: number }> }> }>;
}
export function Money() {
  const user = useUser();
  const { data, error, reload } = useLoad<MoneyData>('/money');
  const bookings = useLoad<Array<{ id: string; number: number; lead: { name: string } }>>('/bookings?view=active');
  const act = useAction();
  const [mode, setMode] = useState('BANK');
  if (!data) return <Page title="Money"><Loader error={error} onRetry={reload} /></Page>;
  const accounts = ['OWNER', 'GM', 'ACCOUNTS_MANAGER'].includes(user.role);
  const after = (p: Promise<unknown>) => p.then(reload);
  return (
    <Page title="Money" action={accounts ? (
      <SheetButton label="Unknown bank money" title="Money nobody has claimed" save="Add" submit={(f) => after(post('/money/unmatched', { amount: Number(text(f, 'amount')), mode, reference: text(f, 'reference'), payerName: text(f, 'payer') || undefined, mobile: text(f, 'mobile') || undefined, receivedOn: text(f, 'on') }))}>
        <Field label="Amount"><input name="amount" type="number" min="1" step="0.01" required /></Field>
        <Choice label="How" value={mode} onChange={setMode} options={['BANK', 'UPI', 'CHEQUE', 'CARD'].map((m) => ({ value: m, label: modeName(m) }))} />
        <Field label="Bank reference"><input name="reference" required minLength={3} /></Field>
        <Field label="Date"><input name="on" type="date" required max={isoDay()} defaultValue={isoDay()} /></Field>
        <Field label="Payer name (optional)"><input name="payer" /></Field>
        <Field label="Payer mobile (optional)" hint="If this person has no booking, the GM is told"><input name="mobile" inputMode="numeric" pattern="[6-9][0-9]{9}" /></Field>
      </SheetButton>) : null}>
      <Problem text={act.error} />
      <h2 className="group">Payments to confirm <span>{data.pending.length}</span></h2>
      {data.pending.length === 0 ? <Empty>Every receipt is checked.</Empty> : null}
      <div className="rows">
        {data.pending.map((p) => (
          <div className="row" key={p.id}>
            <span><b>{inr(p.amount)}</b><small>{modeName(p.mode)} {p.reference}. Receipt {p.receiptNo}, taken by {p.receivedByName}, {when(p.createdAt)}</small><small><a href={`#/bookings/${p.booking.id}`}>Booking {p.booking.number}, {p.booking.lead.name}</a></small></span>
            {accounts && p.receivedById !== user.id ? (
              <span className="right actions">
                {p.proof ? <ViewFile id={p.proof.id} label={`Proof: ${p.booking.lead.name}`} /> : null}
                <button className="btn main small" disabled={act.busy} onClick={() => void act.run(() => after(post(`/payments/${p.id}/decision`, { approve: true })))}>Money received</button>
                <SheetButton label="Not received" tone="small" save="Reject receipt" saveTone="danger" submit={(f) => after(post(`/payments/${p.id}/decision`, { approve: false, note: text(f, 'note') }))}><Field label="Reason"><input name="note" required /></Field></SheetButton>
              </span>
            ) : <Tag value="RECEIVED" />}
          </div>
        ))}
      </div>
      {data.refunds.length ? <h2 className="group">Refunds to pay <span>{data.refunds.length}</span></h2> : null}
      <div className="rows">
        {data.refunds.map((r) => (
          <div className="row" key={r.id}><span><b>{inr(r.refundDue)} to {r.lead.name}</b><small>Booking {r.number}, {r.cancelReason}. {r.lead.mobile}</small></span>
            {accounts ? <SheetButton label="Mark refunded" tone="main small" save="Save" submit={(f) => after(post(`/bookings/${r.id}/refund`, { reference: text(f, 'reference') }))}><Field label="Bank reference"><input name="reference" required minLength={3} /></Field></SheetButton> : null}</div>
        ))}
      </div>
      {data.unmatched.length ? <h2 className="group">Money nobody has claimed <span>{data.unmatched.length}</span></h2> : null}
      <div className="rows">
        {data.unmatched.map((u) => (
          <div className="row" key={u.id}>
            <span><b>{inr(u.amount)}</b><small>{modeName(u.mode)} {u.reference}, {day(u.receivedOn)}. {u.payerName} {u.mobile}</small>
              {u.maybe.map((m) => <small key={m.id}>May be {m.name}, with {m.assignedTo.name}: {m.bookings[0] ? `booking ${m.bookings[0].number}` : <b>no booking found</b>}</small>)}</span>
            <SheetButton label="Settle" tone="small" save="Settle" submit={(f) => after(post(`/money/unmatched/${u.id}/resolve`, { bookingId: text(f, 'booking') || undefined, note: text(f, 'note') || undefined }))}>
              <Field label="Link to booking"><select name="booking" defaultValue={u.maybe.find((m) => m.bookings[0])?.bookings[0].id ?? ''}><option value="">Not for a booking</option>{[...new Map([...u.maybe.flatMap((m) => m.bookings.map((b) => ({ ...b, name: m.name }))), ...(bookings.data ?? []).map((b) => ({ id: b.id, number: b.number, name: b.lead.name }))].map((b) => [b.id, b])).values()].map((b) => <option key={b.id} value={b.id}>{b.number}, {b.name}</option>)}</select></Field>
              <Field label="Note" hint="Needed when it is not for a booking"><input name="note" /></Field>
            </SheetButton>
          </div>
        ))}
      </div>
    </Page>
  );
}

interface CheckLead { id: string; number: number; name: string; mobile: string; model: string; stage: string; createdAt: string; lastCheckedAt: string | null; claimedAt: string | null; claimNote: string | null; assignedTo: { name: string } }
export function Checks() {
  const user = useUser();
  const { data, error, reload } = useLoad<{ due: CheckLead[]; claims: CheckLead[] }>('/checks');
  const [outcome, setOutcome] = useState('');
  if (!data) return <Page title="Customer checks"><Loader error={error} onRetry={reload} /></Page>;
  const boss = ['OWNER', 'GM'].includes(user.role);
  return (
    <Page title="Customer checks">
      <p className="muted">Ask the customer directly whether they have booked. If they say yes and no booking exists, the GM and Accounts are told. The sales team is not.</p>
      {data.claims.length ? <h2 className="group">Says booked, no booking found <span>{data.claims.length}</span></h2> : null}
      <div className="rows">
        {data.claims.map((l) => <div className="row late" key={l.id}><span><b><a href={`#/leads/${l.id}`}>{l.name}</a></b><small>{l.mobile}, {l.model}. Salesperson {l.assignedTo.name}. {l.claimNote}</small></span>
          {boss ? <SheetButton label="Close" tone="small" title="What did you find?" save="Close" submit={(f) => post(`/checks/${l.id}/close`, { reason: text(f, 'reason') }).then(reload)}><Field label="Finding"><textarea name="reason" required minLength={3} /></Field></SheetButton> : null}</div>)}
      </div>
      <h2 className="group">To ask <span>{data.due.length}</span></h2>
      {data.due.length === 0 ? <Empty>No customers to ask today.</Empty> : null}
      <div className="rows">
        {data.due.map((l) => (
          <div className="row" key={l.id}>
            <span><b>{l.name}</b><small>{l.model}, came {day(l.createdAt)}, {words(l.stage)}. With {l.assignedTo.name}</small></span>
            {user.role === 'ACCOUNTS_MANAGER' ? null : (
              <span className="right actions">
                <a className="btn small" href={`tel:+91${l.mobile}`}>Call</a>
                <a className="btn small" target="_blank" rel="noreferrer" href={whatsapp(l.mobile, `Hello ${l.name}, thank you for your interest in the ${l.model}. Have you booked your car with us yet? Please reply YES or NO.`)}>WhatsApp</a>
                <SheetButton label="Answer" tone="main small" title={`What did ${l.name} say?`} save="Save" submit={async (f) => { if (!outcome) throw new Error('Choose an answer'); await post(`/checks/${l.id}`, { outcome, note: text(f, 'note') || undefined }); setOutcome(''); reload(); }}>
                  <Choice label="Answer" value={outcome} onChange={setOutcome} options={[['STILL_LOOKING', 'Still looking'], ['BOOKED_WITH_US', 'Booked with us'], ['BOUGHT_ELSEWHERE', 'Bought elsewhere'], ['NO_ANSWER', 'No answer']].map(([value, label]) => ({ value, label }))} />
                  <Field label="Details" hint="If booked: when, how much, paid to whom"><textarea name="note" rows={3} /></Field>
                </SheetButton>
              </span>
            )}
          </div>
        ))}
      </div>
    </Page>
  );
}

interface Counts { name: string; enquiries: number; met: number; drives: number; quoted: number; booked: number; delivered: number; lost: number; quotedAndBooked: number; drivenAndBooked: number }
interface ReportData { total: Counts | null; bySales: Counts[]; bySource: Counts[]; byModel: Counts[]; medianFirstContactMinutes: number | null; moneyVerified: number; activeBookings: number; waitingForCar: number; queue: Array<{ name: string; count: number; oldestHours: number }>; stockAge: Array<{ name: string; count: number }> }
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const minutes = (m: number | null) => (m === null ? '–' : m < 90 ? `${m} min` : `${Math.round(m / 60)} hours`);

/** One measure per bar, so one colour; every bar carries its own number. */
const Bars = ({ rows }: { rows: Array<{ name: string; value: number; note?: string }> }) => {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return <div className="bars">{rows.map((r) => <div key={r.name} title={`${r.name}: ${r.value}`}><span>{r.name}</span><i><b style={{ width: `${(r.value / max) * 100}%` }} /></i><em>{r.value}{r.note ? <small> {r.note}</small> : null}</em></div>)}</div>;
};

export function Reports() {
  const [from, setFrom] = useState(`${isoDay().slice(0, 8)}01`);
  const [to, setTo] = useState(isoDay());
  const [by, setBy] = useState<'bySales' | 'bySource' | 'byModel'>('bySales');
  const { data, error, reload } = useLoad<ReportData>(from && to ? `/reports?from=${from}&to=${to}` : null);
  const t = data?.total;
  return (
    <Page title="Reports">
      <div className="filters"><Field label="Enquiries from"><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="to"><input type="date" value={to} min={from} max={isoDay()} onChange={(e) => setTo(e.target.value)} /></Field></div>
      {!data ? <Loader error={error} onRetry={reload} /> : (
        <>
          <div className="stats cards">
            <div><small>Enquiries</small><b>{t?.enquiries ?? 0}</b></div>
            <div><small>Booked</small><b>{t?.booked ?? 0}</b><small>{pct(t?.booked ?? 0, t?.enquiries ?? 0)} of enquiries</small></div>
            <div><small>Money verified</small><b>{inr(data.moneyVerified)}</b></div>
            <div><small>Usual time to first meeting</small><b>{minutes(data.medianFirstContactMinutes)}</b></div>
            <div><small>Running bookings now</small><b>{data.activeBookings}</b><small>{data.waitingForCar} waiting for a car</small></div>
          </div>
          {t ? (
            <div className="cols even">
              <section className="card"><h2>What happened to these enquiries</h2>
                <Bars rows={[['Enquiries', t.enquiries], ['Met', t.met], ['Test drive given', t.drives], ['Quotation given', t.quoted], ['Booked', t.booked], ['Delivered', t.delivered], ['Lost', t.lost]].map(([name, value]) => ({ name: String(name), value: Number(value), note: name === 'Enquiries' ? '' : pct(Number(value), t.enquiries) }))} />
                <p className="muted">Of customers given a quotation, {pct(t.quotedAndBooked, t.quoted)} booked. Of those who drove the car, {pct(t.drivenAndBooked, t.drives)} booked.</p>
              </section>
              <section className="card"><h2>Free cars by age</h2><Bars rows={data.stockAge.map((s) => ({ name: s.name, value: s.count }))} />
                <h2>Work open now</h2>
                {data.queue.length ? <div className="scroll"><table className="data"><thead><tr><th>Step</th><th>Bookings</th><th>Longest wait</th></tr></thead><tbody>{data.queue.map((q) => <tr key={q.name}><td>{q.name}</td><td>{q.count}</td><td>{q.oldestHours < 48 ? `${q.oldestHours} hours` : `${Math.floor(q.oldestHours / 24)} days`}</td></tr>)}</tbody></table></div> : <p className="muted">Nothing is waiting.</p>}
              </section>
            </div>
          ) : <Empty>No enquiries came in these dates.</Empty>}
          {t ? (
            <section className="card">
              <div className="tabs" role="group">{([['bySales', 'By salesperson'], ['bySource', 'By source'], ['byModel', 'By model']] as const).map(([v, l]) => <button key={v} className={v === by ? 'on' : ''} aria-pressed={v === by} onClick={() => setBy(v)}>{l}</button>)}</div>
              <div className="scroll"><table className="data">
                <thead><tr><th>Name</th><th>Enquiries</th><th>Test drives</th><th>Quotations</th><th>Booked</th><th>Enquiry to booking</th><th>Quotation to booking</th><th>Delivered</th><th>Lost</th></tr></thead>
                <tbody>{data[by].map((r) => <tr key={r.name}><td>{r.name}</td><td>{r.enquiries}</td><td>{r.drives}</td><td>{r.quoted}</td><td>{r.booked}</td><td>{pct(r.booked, r.enquiries)}</td><td>{pct(r.quotedAndBooked, r.quoted)}</td><td>{r.delivered}</td><td>{r.lost}</td></tr>)}</tbody>
              </table></div>
            </section>
          ) : null}
        </>
      )}
    </Page>
  );
}
