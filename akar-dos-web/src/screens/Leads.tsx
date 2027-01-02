import { useState } from 'react';
import { ApiError, post } from '../api';
import { cascade, Dropdowns, modelLevels, StaffPicker, type Chosen } from '../cascade';
import { useCatalog, type Catalog } from '../catalog';
import { Documents, type Doc } from '../files';
import { ActionForm, Choice, day, Empty, Field, go, inr, isoDay, Loader, localInput, Page, Pager, SheetButton, Tabs, Tag, text, useAction, useLoad, useUser, whatsapp, when, words, Problem } from '../ui';
import { CustomerDetails } from './Customer';

const SOURCES = ['Walk-in', 'Phone', 'Reference', 'Website', 'Social media', 'Event', 'Company lead', 'Exchange mela'];
const SELLERS = ['OWNER', 'GM', 'EV_MANAGER', 'PV_MANAGER', 'TL', 'SALES'];

interface Row { id: string; number: number; name: string; mobile: string; model: string; fuel: string; stage: string; grade: string; source: string; nextFollowUpAt: string | null; firstContactAt: string | null; assignedTo: { name: string } }

export function Leads({ start = 'open' }: { start?: string }) {
  const [view, setView] = useState(start);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const { data, meta, error, reload } = useLoad<Row[]>(`/leads?view=${view}&page=${page}&q=${encodeURIComponent(q)}`);
  return (
    <Page title="Enquiries" action={<a className="btn main" href="#/leads/new">New enquiry</a>}>
      <input className="search" type="search" placeholder="Name, mobile or enquiry number" aria-label="Search enquiries" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      <Tabs value={view} onChange={(v) => { setView(v); setPage(1); }} tabs={[['open', 'Open'], ['first', 'Call first'], ['due', 'To follow up'], ['new', 'New'], ['contacted', 'Spoken to'], ['driven', 'Test drive done'], ['quoted', 'Quoted'], ['booked', 'Booked'], ['delivered', 'Delivered'], ['exchange', 'Old car'], ['loan', 'Loan'], ['lost', 'Lost'], ['today', 'Came today'], ['all', 'All']]} />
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

/** Three things at the desk: name, mobile, model. Then who takes the customer. */
export function NewLead({ toQuote = false }: { toQuote?: boolean }) {
  const user = useUser();
  const { data, error, reload } = useCatalog();
  const [mobile, setMobile] = useState('');
  const [car, setCar] = useState<Chosen>({});
  const [source, setSource] = useState('Walk-in');
  const boss = toQuote && ['OWNER', 'GM'].includes(user.role);
  const [keeper, setKeeper] = useState('ME');
  const [saved, setSaved] = useState<{ id: string; number: number; assignedTo: string } | null>(null);
  const known = useLoad<Row[]>(mobile.length === 10 ? `/leads?view=all&q=${mobile}` : null);
  if (!data) return <Page title="New enquiry" back="#/leads"><Loader error={error} onRetry={reload} /></Page>;
  if (data.cars.length === 0) return <Page title="New enquiry" back="#/leads"><Empty>No cars yet. The GM must first upload the price list or stock in Upload lists.</Empty></Page>;
  if (saved) {
    return (
      <Page title="Enquiry saved">
        <div className="card narrow">
          <p><b>{saved.assignedTo}</b> has been told and is coming to the customer.</p>
          <div className="actions"><button className="btn main" onClick={() => setSaved(null)}>Next customer</button><a className="btn" href={`#/leads/${saved.id}`}>Open enquiry {saved.number}</a></div>
        </div>
      </Page>
    );
  }
  const cars = cascade(data.cars, modelLevels<Catalog['cars'][number]>(), car);
  const picked = cars.complete ? cars.rows[0] : undefined;
  const open = known.data?.find((l) => l.mobile === mobile && !['DELIVERED', 'LOST'].includes(l.stage));
  const before = known.data?.find((l) => l.mobile === mobile);
  const people = data.staff.filter((s) => !picked || s.vehicleType === 'ALL' || (s.vehicleType === 'EV') === (picked.vehicleType === 'EV'));
  return (
    <Page title={toQuote ? 'New quotation: the customer' : 'New enquiry'} back={toQuote ? '#/quotations' : '#/leads'}>
      <div className="card">
        <ActionForm label={toQuote ? 'Next: make the quotation' : 'Save and tell the salesperson'} submit={async (f) => {
          if (!picked) throw new ApiError('Choose the model', 400);
          const made = await post<{ id: string; number: number; assignedTo: string }>('/leads', {
            name: text(f, 'name'), mobile, source, model: picked.model, fuel: picked.fuel, consent: f.get('consent') === 'on',
            address: text(f, 'address') || undefined, oldCar: text(f, 'oldCar') || undefined, expectedDate: text(f, 'expectedDate') || undefined, assignedToId: text(f, 'to') === 'NEXT' ? undefined : text(f, 'to') || undefined, teamOfId: text(f, 'to') === 'NEXT' ? text(f, 'team') || undefined : undefined,
          });
          if (toQuote) { go(`#/leads/${made.id}/quote`); return; }
          setSaved(made);
          setMobile(''); setCar({}); setSource('Walk-in');
        }}>
          <div className="grid2">
            <Field label="Mobile"><input value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))} inputMode="numeric" pattern="[6-9][0-9]{9}" title="10-digit mobile number" required autoComplete="off" /></Field>
            <Field label="Customer name"><input key={before?.id ?? 'new'} name="name" required minLength={2} autoComplete="off" defaultValue={before && !open ? before.name : ''} /></Field>
          </div>
          {open ? <p className="notice">This mobile already has an open enquiry with <b>{open.assignedTo.name}</b>. <a href={toQuote ? `#/leads/${open.id}/quote` : `#/leads/${open.id}`}>{toQuote ? 'Make the quotation' : 'Open it'}</a></p> : before ? <p className="notice">Came before: {before.model}, {words(before.stage).toLowerCase()}. With {before.assignedTo.name}.</p> : null}
          <Dropdowns rows={data.cars} levels={modelLevels<Catalog['cars'][number]>()} chosen={car} onChange={setCar} />
          {boss ? <Choice label="Who looks after this customer?" value={keeper} onChange={setKeeper} options={[{ value: 'ME', label: 'Me' }, { value: 'SALES', label: 'A salesperson' }]} /> : null}
          {boss && keeper === 'ME' ? <input type="hidden" name="to" value={user.id} /> : user.role !== 'SALES' ? <StaffPicker key={picked?.vehicleType} staff={people} nextInTurn /> : null}
          <label className="check"><input type="checkbox" name="consent" /> Customer agrees to calls and WhatsApp</label>
          <details className="more-fields">
            <summary>More details (optional)</summary>
            <Choice label="How did they come?" value={source} onChange={setSource} options={SOURCES.map((s) => ({ value: s, label: s }))} />
            <div className="grid2">
              <Field label="Wants the car by"><input name="expectedDate" type="date" min={isoDay()} /></Field>
              <Field label="Area or address"><input name="address" maxLength={300} /></Field>
              <Field label="Old car to exchange"><input name="oldCar" maxLength={200} /></Field>
            </div>
          </details>
        </ActionForm>
      </div>
    </Page>
  );
}

interface Lead extends Row {
  altMobile: string | null; address: string | null; oldCar: string | null; email: string | null; details: Record<string, string>; expectedDate: string | null; consent: boolean; lostReason: string | null; lostTo: string | null; createdAt: string;
  claimedAt?: string | null; claimNote?: string | null; claimClosedAt?: string | null;
  assignedTo: { id: string; name: string };
  activities: Array<{ id: string; type: string; note: string | null; actorName: string; createdAt: string }>;
  testDrives: Array<{ id: string; status: string; scheduledAt: string | null; feedback: string | null; unit: { variant: string } | null }>;
  quotations: Array<{ id: string; version: number; status: string; variant: string; colour: string; total: string; createdAt: string }>;
  bookings: Array<{ id: string; number: number; status: string }>;
  documents: Doc[];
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
  const liveDrive = l.testDrives.some((t) => ['REQUESTED', 'WAITLISTED', 'SCHEDULED', 'READY', 'OUT'].includes(t.status));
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
                <CustomerDetails lead={l} onSaved={reload} />
                <SheetButton label="Log follow-up" save="Save" submit={(f) => after(post(`/leads/${id}/follow-up`, { type: how, note: text(f, 'note'), nextFollowUpAt: new Date(text(f, 'next')).toISOString(), grade: grade || l.grade }))}>
                  <Choice label="How" value={how} onChange={setHow} options={[['CALL', 'Call'], ['WHATSAPP', 'WhatsApp'], ['VISIT', 'Met in person'], ['NOTE', 'Note']].map(([value, label]) => ({ value, label }))} />
                  <Field label="What did they say?"><textarea name="note" required minLength={3} rows={3} /></Field>
                  <Choice label="Interest now" value={grade || l.grade} onChange={setGrade} options={['HOT', 'WARM', 'COLD'].map((g) => ({ value: g, label: words(g) }))} />
                  <Field label="Next follow-up"><input type="datetime-local" name="next" required defaultValue={localInput(new Date(Date.now() + 2 * 86400000))} /></Field>
                </SheetButton>
                {!liveDrive ? (
                  <SheetButton label="Arrange test drive" save="Tell the test drive desk" submit={(f) => after(post(`/leads/${id}/test-drive`, { preferredAt: text(f, 'at') ? new Date(text(f, 'at')).toISOString() : undefined }))}>
                    <p>The coordinator gets the {l.model} {l.fuel} ready. You are told the moment it is.</p>
                    <Field label="For later?" hint="Leave empty if the customer wants it now"><input type="datetime-local" name="at" /></Field>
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
                <StaffPicker staff={catalog.data.staff.filter((s) => s.id !== l.assignedTo.id && (user.role !== 'TL' || s.tl?.id === user.id))} />
              </SheetButton>
            ) : null}
          </section>
          {l.quotations.length ? (
            <section className="card"><h2>Quotations</h2>
              <div className="rows flat">{l.quotations.map((q) => <a key={q.id} className="row" href={`#/quotations/${q.id}`}><span><b>{inr(q.total)}</b><small>Version {q.version}, {q.variant}, {q.colour}</small></span><Tag value={q.status} /></a>)}</div>
            </section>
          ) : null}
          {seller ? (
            <section className="card"><h2>Papers</h2>
              <Documents leadId={id} docs={l.documents} needed={catalog.data?.bookingDocuments ?? []} canAdd={open} onChange={reload} />
            </section>
          ) : null}
          {l.testDrives.length ? (
            <section className="card"><h2>Test drives</h2>
              {l.testDrives.map((t) => (
                <div className="line" key={t.id}>
                  <span><a href="#/drives"><Tag value={t.status} /></a> {t.scheduledAt ? when(t.scheduledAt) : ''} {t.feedback}</span>
                  {seller && ['REQUESTED', 'WAITLISTED', 'SCHEDULED', 'READY'].includes(t.status) ? <button className="btn small" disabled={act.busy} onClick={() => void act.run(() => after(post(`/test-drives/${t.id}/cancel`, { reason: 'Customer cancelled' })))}>Cancel</button> : null}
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
