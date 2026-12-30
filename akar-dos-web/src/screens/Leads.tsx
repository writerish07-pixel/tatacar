import { useState } from 'react';
import { ApiError, post } from '../api';
import { eq, uniq, useCatalog } from '../catalog';
import { ActionForm, Choice, day, Empty, Field, go, inr, isoDay, Loader, localInput, Page, Pager, SheetButton, Tabs, Tag, text, useAction, useLoad, useUser, whatsapp, when, words, Problem } from '../ui';

const SOURCES = ['Walk-in', 'Phone', 'Reference', 'Website', 'Social media', 'Event', 'Company lead', 'Exchange mela'];
const SELLERS = ['OWNER', 'GM', 'EV_MANAGER', 'PV_MANAGER', 'TL', 'SALES'];

interface Row { id: string; number: number; name: string; mobile: string; model: string; fuel: string; stage: string; grade: string; source: string; nextFollowUpAt: string | null; firstContactAt: string | null; assignedTo: { name: string } }

export function Leads() {
  const [view, setView] = useState('open');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const { data, meta, error, reload } = useLoad<Row[]>(`/leads?view=${view}&page=${page}&q=${encodeURIComponent(q)}`);
  return (
    <Page title="Enquiries" action={<a className="btn main" href="#/leads/new">New enquiry</a>}>
      <input className="search" type="search" placeholder="Name, mobile or enquiry number" aria-label="Search enquiries" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      <Tabs value={view} onChange={(v) => { setView(v); setPage(1); }} tabs={[['open', 'Open'], ['due', 'To follow up'], ['won', 'Booked'], ['lost', 'Lost'], ['all', 'All']]} />
      {!data ? <Loader error={error} onRetry={reload} /> : data.length === 0 ? <Empty>No enquiries here.</Empty> : (
        <div className="rows">
          {data.map((l) => (
            <a key={l.id} className="row" href={`#/leads/${l.id}`}>
              <span><b>{l.name}</b><small>{l.model} {l.fuel}, {l.source}. With {l.assignedTo.name}</small></span>
              <span className="right"><Tag value={l.stage} />{l.grade !== 'WARM' ? <Tag value={l.grade} /> : null}<small>{l.nextFollowUpAt ? `Next ${when(l.nextFollowUpAt)}` : ''}</small></span>
            </a>
          ))}
        </div>
      )}
      <Pager page={page} meta={meta} onPage={setPage} />
    </Page>
  );
}

export function NewLead() {
  const user = useUser();
  const { data, error, reload } = useCatalog();
  const [source, setSource] = useState('Walk-in');
  const [model, setModel] = useState('');
  const [fuel, setFuel] = useState('');
  const [grade, setGrade] = useState('WARM');
  const [saved, setSaved] = useState<{ id: string; number: number; assignedTo: string } | null>(null);
  if (!data) return <Page title="New enquiry" back="#/leads"><Loader error={error} onRetry={reload} /></Page>;
  if (data.cars.length === 0) return <Page title="New enquiry" back="#/leads"><Empty>No cars yet. The GM must first upload the price list or stock in Upload lists.</Empty></Page>;
  if (saved) {
    return (
      <Page title="Enquiry saved">
        <div className="card narrow">
          <p>Enquiry {saved.number} is with <b>{saved.assignedTo}</b>, who has been told.</p>
          <div className="actions"><a className="btn main" href={`#/leads/${saved.id}`}>Open enquiry</a><button className="btn" onClick={() => setSaved(null)}>Add another</button></div>
        </div>
      </Page>
    );
  }
  const fuels = data.cars.filter((c) => eq(c.model, model)).map((c) => c.fuel);
  return (
    <Page title="New enquiry" back="#/leads">
      <div className="card">
        <ActionForm label="Save enquiry" submit={async (f) => {
          if (!model || !fuel) throw new ApiError('Choose the model and fuel', 400);
          setSaved(await post('/leads', {
            name: text(f, 'name'), mobile: text(f, 'mobile'), source, model, fuel, grade, consent: f.get('consent') === 'on',
            address: text(f, 'address') || undefined, oldCar: text(f, 'oldCar') || undefined, expectedDate: text(f, 'expectedDate') || undefined, assignedToId: text(f, 'assignedToId') || undefined,
          }));
          setModel(''); setFuel('');
        }}>
          <div className="grid2">
            <Field label="Customer name"><input name="name" required minLength={2} autoComplete="off" /></Field>
            <Field label="Mobile"><input name="mobile" inputMode="numeric" pattern="[6-9][0-9]{9}" title="10-digit mobile number" required autoComplete="off" /></Field>
          </div>
          <Choice label="How did they come?" value={source} onChange={setSource} options={SOURCES.map((s) => ({ value: s, label: s }))} />
          <Choice label="Model" value={model} onChange={(m) => { setModel(m); const only = data.cars.filter((c) => eq(c.model, m)); setFuel(only.length === 1 ? only[0].fuel : ''); }} options={uniq(data.cars.map((c) => c.model)).map((m) => ({ value: m, label: m }))} />
          {model ? <Choice label="Fuel" value={fuel} onChange={setFuel} options={uniq(fuels).map((m) => ({ value: m, label: m }))} /> : null}
          <Choice label="Interest" value={grade} onChange={setGrade} options={['HOT', 'WARM', 'COLD'].map((g) => ({ value: g, label: words(g) }))} />
          <div className="grid2">
            {user.role !== 'SALES' ? (
              <Field label="Salesperson"><select name="assignedToId" defaultValue=""><option value="">Next in turn</option>{data.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            ) : null}
            <Field label="Wants the car by"><input name="expectedDate" type="date" min={isoDay()} /></Field>
            <Field label="Area or address"><input name="address" maxLength={300} /></Field>
            <Field label="Old car to exchange"><input name="oldCar" maxLength={200} /></Field>
          </div>
          <label className="check"><input type="checkbox" name="consent" /> Customer agrees to be contacted by call and WhatsApp</label>
        </ActionForm>
      </div>
    </Page>
  );
}

interface Lead extends Row {
  altMobile: string | null; address: string | null; oldCar: string | null; expectedDate: string | null; consent: boolean; lostReason: string | null; lostTo: string | null; createdAt: string;
  claimedAt?: string | null; claimNote?: string | null; claimClosedAt?: string | null;
  assignedTo: { id: string; name: string };
  activities: Array<{ id: string; type: string; note: string | null; actorName: string; createdAt: string }>;
  testDrives: Array<{ id: string; status: string; scheduledAt: string | null; feedback: string | null; unit: { variant: string } | null }>;
  quotations: Array<{ id: string; version: number; status: string; variant: string; colour: string; total: string; createdAt: string }>;
  bookings: Array<{ id: string; number: number; status: string }>;
}

export function LeadPage({ id }: { id: string }) {
  const user = useUser();
  const { data: l, error, reload } = useLoad<Lead>(`/leads/${id}`);
  const catalog = useCatalog();
  const act = useAction();
  const [grade, setGrade] = useState('');
  const [how, setHow] = useState('CALL');
  if (!l) return <Page title="Enquiry" back="#/leads"><Loader error={error} onRetry={reload} /></Page>;
  const open = !['BOOKED', 'DELIVERED', 'LOST'].includes(l.stage);
  const seller = SELLERS.includes(user.role);
  const liveDrive = l.testDrives.some((t) => ['REQUESTED', 'WAITLISTED', 'SCHEDULED', 'OUT'].includes(t.status));
  const live = l.bookings.find((b) => b.status !== 'CANCELLED');
  const after = (p: Promise<unknown>) => p.then(reload);
  return (
    <Page title={l.name} back="#/leads" action={<span className="tags"><Tag value={l.stage} /><Tag value={l.grade} /></span>}>
      {l.claimedAt && !l.claimClosedAt ? <p className="notice bad">Customer says they have booked, but no booking exists. {l.claimNote} <a href="#/checks">Open customer checks</a></p> : null}
      <div className="cols">
        <div>
          <section className="card">
            <p className="big">{l.model} {l.fuel}</p>
            <p className="muted">Enquiry {l.number}, {l.source}, {day(l.createdAt)}. With {l.assignedTo.name}</p>
            <div className="actions">
              <a className="btn" href={`tel:+91${l.mobile}`}>Call {l.mobile}</a>
              <a className="btn" target="_blank" rel="noreferrer" href={whatsapp(l.mobile, `Hello ${l.name}, this is ${user.name} from the Tata showroom about the ${l.model}.`)}>WhatsApp</a>
            </div>
            {!l.consent ? <p className="muted">The customer has not agreed to promotional messages.</p> : null}
            <dl>
              {l.address ? <><dt>Address</dt><dd>{l.address}</dd></> : null}
              {l.expectedDate ? <><dt>Wants it by</dt><dd>{day(l.expectedDate)}</dd></> : null}
              {l.oldCar ? <><dt>Old car</dt><dd>{l.oldCar}</dd></> : null}
              {open && l.nextFollowUpAt ? <><dt>Next follow-up</dt><dd>{when(l.nextFollowUpAt)}</dd></> : null}
              {l.lostReason ? <><dt>Lost because</dt><dd>{l.lostReason}{l.lostTo ? `, went to ${l.lostTo}` : ''}</dd></> : null}
            </dl>
            {live ? <a className="btn main" href={`#/bookings/${live.id}`}>Open booking {live.number}</a> : null}
            {open && seller ? (
              <div className="actions">
                <a className="btn main" href={`#/leads/${id}/quote`}>Make quotation</a>
                <SheetButton label="Log follow-up" save="Save" submit={(f) => after(post(`/leads/${id}/follow-up`, { type: how, note: text(f, 'note'), nextFollowUpAt: new Date(text(f, 'next')).toISOString(), grade: grade || l.grade }))}>
                  <Choice label="How" value={how} onChange={setHow} options={[['CALL', 'Call'], ['WHATSAPP', 'WhatsApp'], ['VISIT', 'Met in person'], ['NOTE', 'Note']].map(([value, label]) => ({ value, label }))} />
                  <Field label="What did they say?"><textarea name="note" required minLength={3} rows={3} /></Field>
                  <Choice label="Interest now" value={grade || l.grade} onChange={setGrade} options={['HOT', 'WARM', 'COLD'].map((g) => ({ value: g, label: words(g) }))} />
                  <Field label="Next follow-up"><input type="datetime-local" name="next" required defaultValue={localInput(new Date(Date.now() + 2 * 86400000))} /></Field>
                </SheetButton>
                {!liveDrive ? (
                  <SheetButton label="Test drive" title="Ask for a test drive" save="Send to test drive desk" submit={(f) => after(post(`/leads/${id}/test-drive`, { preferredAt: text(f, 'at') ? new Date(text(f, 'at')).toISOString() : undefined }))}>
                    <Field label="When does the customer want it?" hint="Leave empty for now"><input type="datetime-local" name="at" /></Field>
                  </SheetButton>
                ) : null}
                <SheetButton label="Mark lost" save="Mark lost" saveTone="danger" submit={(f) => after(post(`/leads/${id}/lost`, { reason: text(f, 'reason'), lostTo: text(f, 'lostTo') || undefined }))}>
                  <Field label="Why?"><select name="reason" required defaultValue=""><option value="" disabled>Choose</option>{['Price', 'Waiting time', 'Bought another brand', 'Bought from another Tata dealer', 'Loan refused', 'Plan dropped', 'Cannot be reached', 'Not a real enquiry'].map((r) => <option key={r}>{r}</option>)}</select></Field>
                  <Field label="Bought which car, from whom?"><input name="lostTo" maxLength={120} /></Field>
                </SheetButton>
              </div>
            ) : null}
            {l.stage !== 'LOST' && l.stage !== 'DELIVERED' && ['OWNER', 'GM', 'EV_MANAGER', 'PV_MANAGER', 'TL'].includes(user.role) && catalog.data ? (
              <SheetButton label="Give to someone else" save="Give" submit={(f) => after(post(`/leads/${id}/reassign`, { assignedToId: text(f, 'to') }))}>
                <Field label="Salesperson"><select name="to" required defaultValue="">{<option value="" disabled>Choose</option>}{catalog.data.staff.filter((s) => s.id !== l.assignedTo.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
              </SheetButton>
            ) : null}
          </section>
          {l.quotations.length ? (
            <section className="card"><h2>Quotations</h2>
              <div className="rows flat">{l.quotations.map((q) => <a key={q.id} className="row" href={`#/quotations/${q.id}`}><span><b>{inr(q.total)}</b><small>Version {q.version}, {q.variant}, {q.colour}</small></span><Tag value={q.status} /></a>)}</div>
            </section>
          ) : null}
          {l.testDrives.length ? (
            <section className="card"><h2>Test drives</h2>
              {l.testDrives.map((t) => (
                <div className="line" key={t.id}>
                  <span><Tag value={t.status} /> {t.scheduledAt ? when(t.scheduledAt) : ''} {t.feedback}</span>
                  {seller && ['REQUESTED', 'WAITLISTED', 'SCHEDULED'].includes(t.status) ? <button className="btn small" disabled={act.busy} onClick={() => void act.run(() => after(post(`/test-drives/${t.id}/cancel`, { reason: 'Customer cancelled' })))}>Cancel</button> : null}
                </div>
              ))}
              <Problem text={act.error} />
            </section>
          ) : null}
        </div>
        <section className="card"><h2>History</h2>
          <ol className="log">{l.activities.map((a) => <li key={a.id}><b>{words(a.type)}</b> {a.note}<small>{a.actorName}, {when(a.createdAt)}</small></li>)}</ol>
        </section>
      </div>
      {open && l.stage === 'NEW' && user.id === l.assignedTo.id ? <p className="notice">Meet the customer, then press <b>Log follow-up</b> so your team leader knows.</p> : null}
      {error ? <Problem text={error} /> : null}
      {!seller ? <button className="btn" onClick={() => go('#/leads')}>Done</button> : null}
    </Page>
  );
}
