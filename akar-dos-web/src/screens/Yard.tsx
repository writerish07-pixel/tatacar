import { useState } from 'react';
import { post } from '../api';
import { Choice, day, Empty, Field, Loader, localInput, Page, SheetButton, Tabs, Tag, text, useLoad, useUser, when } from '../ui';

interface Unit { id: string; vin: string; model: string; fuel: string; variant: string; colour: string; modelYear: number; stockDate: string; location: string | null; status: string; booking: { id: string; number: number; lead: { name: string } } | null }
interface Waiting { id: string; number: number; model: string; variant: string; colour: string; fuel: string; queuedAt: string; lead: { name: string } }

export function Stock() {
  const user = useUser();
  const { data, error, reload } = useLoad<{ units: Unit[]; waiting: Waiting[] }>('/stock');
  const [view, setView] = useState('AVAILABLE');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('BLOCKED');
  if (!data) return <Page title="Stock"><Loader error={error} onRetry={reload} /></Page>;
  const n = (s: string) => data.units.filter((u) => u.status === s).length;
  const units = data.units.filter((u) => u.status === view && `${u.vin} ${u.model} ${u.fuel} ${u.variant} ${u.colour} ${u.location ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  const manager = ['OWNER', 'GM', 'EV_MANAGER', 'PV_MANAGER'].includes(user.role);
  const age = (d: string) => Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
  return (
    <Page title="Stock">
      <input className="search" type="search" placeholder="Model, variant, colour or chassis" aria-label="Search stock" value={q} onChange={(e) => setQ(e.target.value)} />
      <Tabs value={view} onChange={setView} tabs={[['AVAILABLE', `Free ${n('AVAILABLE')}`], ['ALLOCATED', `Allotted ${n('ALLOCATED')}`], ['WAITING', `Waiting list ${data.waiting.length}`], ['TRANSIT', `On the way ${n('TRANSIT')}`], ['DEMO', `Demo ${n('DEMO')}`], ['BLOCKED', `Blocked ${n('BLOCKED')}`]]} />
      {view === 'WAITING' ? (
        data.waiting.length === 0 ? <Empty>No customer is waiting for a car.</Empty> : <div className="rows">{data.waiting.map((w, i) => <a className="row" key={w.id} href={`#/bookings/${w.id}`}><span><b>{i + 1}. {w.lead.name}</b><small>{w.model} {w.fuel} {w.variant}, {w.colour}</small></span><small className="right">Since {when(w.queuedAt)}</small></a>)}</div>
      ) : units.length === 0 ? <Empty>No cars here. The GM adds stock in Upload lists.</Empty> : (
        <div className="rows">
          {units.map((u) => (
            <div className="row" key={u.id}>
              <span><b>{u.model} {u.variant}</b><small>{u.fuel}, {u.colour}, {u.modelYear}. {u.vin}{u.location ? `, ${u.location}` : ''}</small>{u.booking ? <small><a href={`#/bookings/${u.booking.id}`}>Booking {u.booking.number}, {u.booking.lead.name}</a></small> : null}</span>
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
  const groups: Array<[string, string[]]> = [['Out now', ['OUT']], ['To plan', ['REQUESTED']], ['Planned', ['SCHEDULED']], ['Waiting for a demo car', ['WAITLISTED']], ['Done today', ['DONE']]];
  return (
    <Page title="Test drives">
      {data.drives.length === 0 ? <Empty>No test drives now.</Empty> : null}
      {groups.map(([title, codes]) => {
        const list = data.drives.filter((d) => codes.includes(d.status));
        return list.length === 0 ? null : (
          <section key={title}><h2 className="group">{title} <span>{list.length}</span></h2>
            <div className="rows">
              {list.map((d) => {
                const demos = data.demos.filter((x) => x.model.toLowerCase() === d.model.toLowerCase() && x.fuel.toLowerCase() === d.fuel.toLowerCase());
                return (
                  <div className="row" key={d.id}>
                    <span><b>{d.lead.name}</b><small>{d.model} {d.fuel}{d.unit ? `, ${d.unit.variant}` : ''}. {d.lead.mobile}, with {d.lead.assignedTo.name}</small>
                      <small>{d.status === 'DONE' ? `${(d.kmIn ?? 0) - (d.kmOut ?? 0)} km. ${d.feedback}` : d.scheduledAt ? when(d.scheduledAt) : d.preferredAt ? `Wants ${when(d.preferredAt)}` : 'Wants it now'}</small></span>
                    {desk ? (
                      <span className="right actions">
                        {['REQUESTED', 'SCHEDULED'].includes(d.status) ? <SheetButton label={d.status === 'REQUESTED' ? 'Plan' : 'Change'} tone={d.status === 'REQUESTED' ? 'main small' : 'small'} title={`Plan for ${d.lead.name}`} save="Fix the time" submit={(f) => after(post(`/test-drives/${d.id}/schedule`, { unitId: text(f, 'unit'), scheduledAt: new Date(text(f, 'at')).toISOString() }))}>
                          <Field label="Demo car"><select name="unit" required>{demos.map((x) => <option key={x.id} value={x.id}>{x.variant}, {x.vin}</option>)}</select></Field>
                          <Field label="Time"><input type="datetime-local" name="at" required defaultValue={localInput(new Date(d.preferredAt && new Date(d.preferredAt) > new Date() ? d.preferredAt : Date.now() + 600000))} /></Field></SheetButton> : null}
                        {d.status === 'SCHEDULED' ? <SheetButton label="Car out" tone="main small" title={`Car out: ${d.lead.name}`} save="Car is out" submit={(f) => after(post(`/test-drives/${d.id}/out`, { licenceNo: text(f, 'licence'), kmOut: Number(text(f, 'km')) }))}>
                          <Field label="Driving licence number"><input name="licence" required minLength={6} /></Field>
                          <Field label="Kilometres now"><input name="km" type="number" min={0} step={1} required defaultValue={demos.find((x) => x.id === d.unit?.id)?.lastKm ?? ''} /></Field></SheetButton> : null}
                        {d.status === 'OUT' ? <SheetButton label="Car back" tone="main small" title={`Car back: ${d.lead.name}`} save="Finish" submit={(f) => after(post(`/test-drives/${d.id}/in`, { kmIn: Number(text(f, 'km')), feedback: text(f, 'feedback') }))}>
                          <Field label="Kilometres now"><input name="km" type="number" min={d.kmOut ?? 0} step={1} required /></Field>
                          <Field label="What did the customer think?"><textarea name="feedback" required minLength={2} rows={3} /></Field></SheetButton> : null}
                        {['REQUESTED', 'SCHEDULED', 'WAITLISTED'].includes(d.status) ? <SheetButton label="Cancel" tone="small" title="Cancel test drive" save="Cancel test drive" saveTone="danger" submit={(f) => after(post(`/test-drives/${d.id}/cancel`, { reason: text(f, 'reason') }))}><Field label="Reason"><input name="reason" required minLength={3} /></Field></SheetButton> : null}
                      </span>
                    ) : <Tag value={d.status} />}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </Page>
  );
}
