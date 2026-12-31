import { useState } from 'react';
import { post } from '../api';
import { cascade, colourLevel, Dropdowns, modelLevels, variantLevel, type Chosen, type Level } from '../cascade';
import { Choice, day, Empty, Field, inr, Loader, localInput, Page, SheetButton, Tabs, text, useLoad, useUser, when, carName } from '../ui';

interface Unit { id: string; vin: string; model: string; fuel: string; variant: string; colour: string; modelYear: number; stockDate: string; location: string | null; heldFor: string | null; oldStockSupport: string | null; status: string; booking: { id: string; number: number; lead: { name: string } } | null }
interface Waiting { id: string; number: number; model: string; variant: string; colour: string; fuel: string; queuedAt: string; lead: { name: string } }

const STOCK: Array<Level<Unit>> = [...modelLevels<Unit>(['All models', 'All fuels']), variantLevel<Unit>('All variants'), colourLevel<Unit>('All colours')];

export function Stock() {
  const user = useUser();
  const { data, error, reload } = useLoad<{ units: Unit[]; waiting: Waiting[] }>('/stock');
  const [view, setView] = useState('AVAILABLE');
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<Chosen>({});
  const [status, setStatus] = useState('BLOCKED');
  if (!data) return <Page title="Stock"><Loader error={error} onRetry={reload} /></Page>;
  const picked = cascade(data.units, STOCK, chosen).rows;
  const n = (s: string) => picked.filter((u) => u.status === s).length;
  const units = picked.filter((u) => u.status === view && `${u.vin} ${u.model} ${u.fuel} ${u.variant} ${u.colour} ${u.location ?? ''} ${u.heldFor ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  const manager = ['OWNER', 'GM', 'EV_MANAGER', 'PV_MANAGER'].includes(user.role);
  const age = (d: string) => Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
  return (
    <Page title="Stock">
      <Dropdowns rows={data.units} levels={STOCK} chosen={chosen} onChange={setChosen} />
      <input className="search" type="search" placeholder="Model, variant, colour or chassis" aria-label="Search stock" value={q} onChange={(e) => setQ(e.target.value)} />
      <Tabs value={view} onChange={setView} tabs={[['AVAILABLE', `Free ${n('AVAILABLE')}`], ['ALLOCATED', `Allotted ${n('ALLOCATED')}`], ['WAITING', `Waiting list ${data.waiting.length}`], ['TRANSIT', `On the way ${n('TRANSIT')}`], ['DEMO', `Demo ${n('DEMO')}`], ['BLOCKED', `Blocked ${n('BLOCKED')}`]]} />
      {view === 'WAITING' ? (
        data.waiting.length === 0 ? <Empty>No customer is waiting for a car.</Empty> : <div className="rows">{data.waiting.map((w, i) => <a className="row" key={w.id} href={`#/bookings/${w.id}`}><span><b>{i + 1}. {w.lead.name}</b><small>{w.model} {w.fuel} {w.variant}, {w.colour}</small></span><small className="right">Since {when(w.queuedAt)}</small></a>)}</div>
      ) : units.length === 0 ? <Empty>No cars here. The GM adds stock in Upload lists.</Empty> : (
        <div className="rows">
          {units.map((u) => (
            <div className="row" key={u.id}>
              <span><b>{carName(u)}</b><small>{u.fuel}, {u.colour}, {u.modelYear}. {u.vin}{u.location ? `, ${u.location}` : ''}</small>{u.heldFor ? <small>Held for {u.heldFor}</small> : null}{u.oldStockSupport ? <small>Tata support on this old car (RAS): {inr(u.oldStockSupport)}</small> : null}{u.booking ? <small><a href={`#/bookings/${u.booking.id}`}>Booking {u.booking.number}, {u.booking.lead.name}</a></small> : null}</span>
              <span className="right"><small>{age(u.stockDate)} days, since {day(u.stockDate)}</small>
                {manager && u.status !== 'ALLOCATED' ? <SheetButton label="Change" tone="small" title={u.vin} save="Save" submit={(f) => post(`/stock/${u.id}/status`, { status, reason: text(f, 'reason') }).then(reload)}>
                  <Choice label="Mark as" value={status} onChange={setStatus} options={[['AVAILABLE', 'Free'], ['DEMO', 'Demo'], ['TRANSIT', 'On the way'], ['BLOCKED', 'Blocked']].map(([value, label]) => ({ value, label }))} />
                  <Field label="Reason"><input name="reason" required minLength={3} /></Field></SheetButton> : null}</span>
            </div>
          ))}
        </div>
      )}
    </Page>
  );
}

interface Drive { id: string; status: string; model: string; fuel: string; preferredAt: string | null; scheduledAt: string | null; kmOut: number | null; kmIn: number | null; feedback: string | null; lead: { id: string; name: string; mobile: string; assignedTo: { name: string } }; unit: { id: string; vin: string; variant: string } | null }
interface Demo { id: string; vin: string; model: string; fuel: string; variant: string; lastKm: number | null }

export function Drives() {
  const user = useUser();
  const { data, error, reload } = useLoad<{ drives: Drive[]; demos: Demo[] }>('/test-drives');
  if (!data) return <Page title="Test drives"><Loader error={error} onRetry={reload} /></Page>;
  const desk = ['OWNER', 'GM', 'TD_COORDINATOR'].includes(user.role);
  const after = (p: Promise<unknown>) => p.then(reload);
  const groups: Array<[string, string[]]> = desk
    ? [['Get the car ready', ['REQUESTED', 'SCHEDULED']], ['Ready, waiting for the customer', ['READY']], ['Out now', ['OUT']], ['Waiting for a demo car', ['WAITLISTED']], ['Done today', ['DONE']]]
    : [['Car is ready: go', ['READY']], ['Out now', ['OUT']], ['Being made ready', ['REQUESTED', 'SCHEDULED']], ['Waiting for a demo car', ['WAITLISTED']], ['Done today', ['DONE']]];
  return (
    <Page title="Test drives">
      {data.drives.length === 0 ? <Empty>{desk ? 'No test drives now. You are told when a salesperson asks for one.' : 'No test drives now. Ask for one from the customer\'s enquiry.'}</Empty> : null}
      {groups.map(([title, codes]) => {
        const list = data.drives.filter((d) => codes.includes(d.status));
        return list.length === 0 ? null : (
          <section key={title}><h2 className="group">{title} <span>{list.length}</span></h2>
            <div className="rows">{list.map((d) => <DriveRow key={d.id} d={d} desk={desk} after={after} busyWith={data.drives.filter((x) => ['READY', 'OUT'].includes(x.status) && x.id !== d.id)} demos={data.demos.filter((x) => x.model.toLowerCase() === d.model.toLowerCase() && x.fuel.toLowerCase() === d.fuel.toLowerCase())} />)}</div>
          </section>
        );
      })}
    </Page>
  );
}

function DriveRow({ d, desk, demos, busyWith, after }: { d: Drive; desk: boolean; demos: Demo[]; busyWith: Drive[]; after: (p: Promise<unknown>) => Promise<unknown> }) {
  const free = demos.filter((x) => !busyWith.some((b) => b.unit?.id === x.id));
  const cars = (list: Demo[]) => <Field label="Demo car"><select name="unit" required defaultValue={d.unit?.id}>{list.map((x) => <option key={x.id} value={x.id}>{x.variant}, {x.vin}</option>)}</select></Field>;
  const waiting = ['REQUESTED', 'SCHEDULED'].includes(d.status);
  return (
    <div className={`row ${d.status === 'READY' ? 'due' : ''}`}>
      <span>
        <b>{d.lead.name}</b>
        <small>{d.model} {d.fuel}{d.unit ? `, ${d.unit.variant}` : ''}. {d.lead.mobile}, with {d.lead.assignedTo.name}</small>
        <small>{d.status === 'DONE' ? `${(d.kmIn ?? 0) - (d.kmOut ?? 0)} km. ${d.feedback}` : d.scheduledAt ? when(d.scheduledAt) : d.preferredAt ? `Wants ${when(d.preferredAt)}` : 'Wants it now'}</small>
        {d.status === 'DONE' && !desk ? <a href={`#/leads/${d.lead.id}/quote`}>Make quotation</a> : null}
      </span>
      <span className="right actions">
        {desk && waiting ? (free.length ? (
          <SheetButton label="Car is ready" tone="main small" title={`Ready for ${d.lead.name}`} save={`Tell ${d.lead.assignedTo.name}`} submit={(f) => after(post(`/test-drives/${d.id}/ready`, { unitId: text(f, 'unit') }))}>
            <p>Clean, enough fuel or charge, papers in the car, seat and mirrors set.</p>{cars(free)}
          </SheetButton>
        ) : <small>All {d.model} demo cars are busy</small>) : null}
        {desk && waiting ? (
          <SheetButton label={d.status === 'SCHEDULED' ? 'Change time' : 'For later'} tone="small" title={`Fix a time for ${d.lead.name}`} save="Fix the time" submit={(f) => after(post(`/test-drives/${d.id}/schedule`, { unitId: text(f, 'unit'), scheduledAt: new Date(text(f, 'at')).toISOString() }))}>
            {cars(demos)}<Field label="Time"><input type="datetime-local" name="at" required defaultValue={localInput(new Date(d.preferredAt && new Date(d.preferredAt) > new Date() ? d.preferredAt : Date.now() + 3600000))} /></Field>
          </SheetButton>
        ) : null}
        {d.status === 'READY' ? (
          <SheetButton label="Start test drive" tone="main small" title={`Start: ${d.lead.name}`} save="Start" submit={(f) => after(post(`/test-drives/${d.id}/out`, { licenceNo: text(f, 'licence'), kmOut: Number(text(f, 'km')) }))}>
            <Field label="Customer's driving licence number"><input name="licence" required minLength={6} /></Field>
            <Field label="Kilometres now"><input name="km" type="number" min={0} step={1} required defaultValue={demos.find((x) => x.id === d.unit?.id)?.lastKm ?? ''} /></Field>
          </SheetButton>
        ) : null}
        {d.status === 'OUT' ? (
          <SheetButton label="Finish test drive" tone="main small" title={`Finish: ${d.lead.name}`} save="Finish" submit={(f) => after(post(`/test-drives/${d.id}/in`, { kmIn: Number(text(f, 'km')), feedback: text(f, 'feedback') }))}>
            <Field label="Kilometres now"><input name="km" type="number" min={d.kmOut ?? 0} step={1} required /></Field>
            <Field label="What did the customer think?"><textarea name="feedback" required minLength={2} rows={3} /></Field>
          </SheetButton>
        ) : null}
        {['REQUESTED', 'SCHEDULED', 'WAITLISTED', 'READY'].includes(d.status) ? <SheetButton label="Cancel" tone="small" title="Cancel test drive" save="Cancel test drive" saveTone="danger" submit={(f) => after(post(`/test-drives/${d.id}/cancel`, { reason: text(f, 'reason') }))}><Field label="Reason"><input name="reason" required minLength={3} /></Field></SheetButton> : null}
      </span>
    </div>
  );
}
