import { Empty, Loader, useLoad } from '../ui';

interface Stage { key: string; label: string; count: number; to: string; next: string }
interface Work { label: string; count: number; to: string; next: string }
interface Next { id: string; name: string; mobile: string; model: string; stage: string; why: string; to: string; owner: string; late: boolean }
interface Month { enquiries: number; contacted: number; driven: number; quoted: number; booked: number; delivered: number }
interface Pipe { stages: Stage[]; work: Work[]; month: Month; next: Next[] }

const MONTH: Array<[keyof Month, string]> = [['enquiries', 'Enquiries'], ['contacted', 'Called'], ['driven', 'Test driven'], ['quoted', 'Quoted'], ['booked', 'Booked'], ['delivered', 'Delivered']];

/** The salesperson's day: where each customer stands, and who needs a call. */
export function Pipeline({ team }: { team: boolean }) {
  const { data, error, reload } = useLoad<Pipe>('/dashboard/pipeline');
  if (!data) return <Loader error={error} onRetry={reload} />;
  const month = data.month;
  const rate = (part: number) => (month.enquiries ? `${Math.round((part / month.enquiries) * 100)}%` : '—');
  return (
    <>
      <section>
        <h2 className="group">{team ? 'Sales pipeline' : 'Your pipeline'} <span>{data.stages.filter((s) => s.key !== 'LOST' && s.key !== 'DELIVERED').reduce((n, s) => n + s.count, 0)} open</span></h2>
        <p className="muted">A customer moves on only when the step has happened. Each number opens that list.</p>
        <div className="pipeline">
          {data.stages.map((s) => (
            <a key={s.key} href={s.to}>
              <b>{s.count}</b>
              <span>{s.label}</span>
              <small>{s.next}</small>
            </a>
          ))}
        </div>
      </section>
      <section>
        <h2 className="group">Do next</h2>
        <div className="tiles">{data.work.map((w) => <a key={w.label} href={w.to}><b>{w.count}</b><span>{w.label}</span><small>{w.next}</small></a>)}</div>
      </section>
      <section>
        <h2 className="group">This month</h2>
        <div className="stats cards">{MONTH.map(([key, label]) => <div key={key}><b>{month[key]}</b><span>{label}</span><small>{key === 'enquiries' ? 'Came in' : `${rate(month[key])} of enquiries`}</small></div>)}</div>
        <p className="muted">Counts the enquiries that arrived this month, and how far each one has gone.</p>
      </section>
      <section>
        <h2 className="group">Customers to act on <span>{data.next.length}</span></h2>
        {data.next.length === 0 ? <Empty>No customer is waiting for a call, a drive, a colour or booking papers.</Empty> : (
          <div className="rows">
            {data.next.map((row) => (
              <a key={`${row.id}-${row.why}`} className={`row ${row.late ? 'late' : 'due'}`} href={row.to}>
                <span><b>{row.name}</b><small>{row.model} · {row.mobile}{team ? ` · ${row.owner}` : ''}</small></span>
                <span className="right"><b>{row.why}</b><small>{row.stage.replaceAll('_', ' ').toLowerCase()}</small></span>
              </a>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
