import { useState } from 'react';
import { get, post } from '../api';
import { readLetter } from '../letter';
import { day, Empty, Field, go, inr, isoDay, Loader, Page, Problem, useAction, useLoad, when } from '../ui';

interface LetterRow { id: string; kind: string; status: string; startsOn: string; endsOn: string; fileName: string; uploadedByName: string; uploadedAt: string; appliedByName: string | null; appliedAt: string | null }
interface Amount { code: string; label: string; amount: number; until?: string }
interface Row { key: string; model: string; cars: string; amounts: Amount[]; max: number; addsUp: boolean; onlyOne: boolean; unknown: string }
interface Ask { reason: string; choices: string[] }
interface Car { id: string; model: string; fuel: string; variant: string; modelYear: number; row: string; doubt: boolean; picked: boolean; ask: Ask | null }
interface View {
  id: string; kind: string; status: string; from: string; to: string; region: string; year: number; fileName: string; uploadedAt: string; uploadedByName: string; appliedAt: string | null; appliedByName: string | null;
  rows: Row[]; cars: Car[]; offers: Array<{ label: string; lines: Array<{ model: string; amount: number }> }>; others: Array<{ code: string; label: string; cars: number }>; notes: string[]; otherYears: number;
}
const KINDS: Array<[string, string]> = [['PV', 'Petrol, diesel and CNG'], ['EV', 'Electric']];
const kindName = (k: string) => KINDS.find(([v]) => v === k)?.[1] ?? k;
const span = (x: { startsOn: string; endsOn: string }) => `${day(x.startsOn)} to ${day(x.endsOn)}`;
const ended = (x: { endsOn: string }) => x.endsOn.slice(0, 10) < isoDay();

function LetterUpload() {
  const act = useAction();
  return (
    <>
      <Field label="Scheme letter (PDF)" hint="The letter for petrol, diesel and CNG or the one for electric cars. You check what the app has read before it is used.">
        <input type="file" accept="application/pdf,.pdf" disabled={act.busy} onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          void act.run(async () => {
            if (file.size > 8 * 1024 * 1024) throw new Error('This PDF is larger than 8 MB');
            const body = new FormData();
            body.append('pages', JSON.stringify(await readLetter(file)));
            body.append('name', file.name);
            body.append('file', file);
            const { id } = await post<{ id: string }>('/scheme-letters', body);
            go(`#/schemes/${id}`);
          });
        }} />
      </Field>
      {act.busy ? <p role="status">Reading the letter…</p> : null}
      <Problem text={act.error} />
    </>
  );
}

/** On the dashboard of the owner and GM. */
export function SchemeCard() {
  const { data } = useLoad<LetterRow[]>('/scheme-letters');
  if (!data) return null;
  return (
    <section className="card">
      <h2>Scheme letters</h2>
      <InUse letters={data} />
      <LetterUpload />
      <a href="#/schemes">All scheme letters</a>
    </section>
  );
}

const InUse = ({ letters }: { letters: LetterRow[] }) => (
  <div className="rows">
    {KINDS.map(([kind, name]) => {
      const now = letters.find((l) => l.kind === kind && l.status === 'ACTIVE');
      const waiting = letters.find((l) => l.kind === kind && l.status === 'DRAFT');
      return (
        <div key={kind} className={`row ${now && !ended(now) ? '' : 'late'}`}>
          <span><b>{name}</b><small>{!now ? 'No letter is in use yet.' : ended(now) ? `${span(now)}. This letter has ended. Upload the new one. Until then quotations go on with it.` : `${span(now)}, in use.`}</small>
            {waiting ? <small><a href={`#/schemes/${waiting.id}`}>Letter of {span(waiting)} is not used yet. Check it</a></small> : null}</span>
          {now ? <a className="right" href={`#/schemes/${now.id}`}>Open</a> : null}
        </div>
      );
    })}
  </div>
);

export function Schemes() {
  const { data, error, reload } = useLoad<LetterRow[]>('/scheme-letters');
  if (!data) return <Page title="Scheme letters"><Loader error={error} onRetry={reload} /></Page>;
  const old = data.filter((l) => l.status === 'OLD');
  return (
    <Page title="Scheme letters">
      <section className="card"><h2>Upload a new letter</h2><LetterUpload /></section>
      <h2 className="group">In use</h2>
      <InUse letters={data} />
      {old.length ? <><h2 className="group">Earlier letters <span>{old.length}</span></h2><div className="rows">{old.map((l) => <a className="row" key={l.id} href={`#/schemes/${l.id}`}><span><b>{kindName(l.kind)}</b><small>{span(l)}</small></span><small className="right">{l.fileName}</small></a>)}</div></> : null}
    </Page>
  );
}

export function SchemeLetterPage({ id }: { id: string }) {
  const { data, error, reload } = useLoad<View>(`/scheme-letters/${id}`);
  const [moved, setMoved] = useState<Record<string, string>>({});
  const [keep, setKeep] = useState<string[]>([]);
  const act = useAction();
  const file = useAction();
  if (!data) return <Page title="Scheme letter" back="#/schemes"><Loader error={error} onRetry={reload} /></Page>;
  const lineOf = (c: Car) => moved[c.id] ?? c.row;
  const on = (key: string) => data.cars.filter((c) => lineOf(c) === key);
  const model = (r: Row) => (r.cars.toLowerCase().includes(r.model.split(' ')[0].toLowerCase()) ? r.cars : `${r.model}: ${r.cars}`);
  const near = (c: Car) => data.rows.filter((r) => r.addsUp && r.model.toLowerCase().startsWith(c.model.toLowerCase().split(' ')[0]));
  const changes = data.cars.filter((c) => moved[c.id] !== undefined && (moved[c.id] !== c.row || (Boolean(c.ask) && !c.picked)));
  const wrong = data.rows.filter((r) => !r.addsUp);
  const strange = data.rows.filter((r) => r.unknown && r.addsUp);
  const waiting = data.cars.filter((c) => c.ask && moved[c.id] === undefined && !c.picked);
  const without = data.cars.filter((c) => !c.ask && lineOf(c) === '');
  const early = data.from > isoDay();
  const used = data.status === 'ACTIVE';
  const name = (c: Car) => `${c.model} ${c.variant}, ${c.fuel}, ${c.modelYear}`;
  const line = (c: Car) => (
    <label className="move" key={c.id}><span>{c.variant}{data.cars.some((x) => x !== c && x.variant === c.variant) ? `, ${c.fuel}, ${c.modelYear}` : ''}{c.picked && moved[c.id] === undefined ? <small>Chosen by you</small> : null}</span>
      <select aria-label={`Line of the letter for ${c.variant}`} value={lineOf(c)} onChange={(e) => setMoved({ ...moved, [c.id]: e.target.value })}>
        <option value="">No offer</option>{near(c).map((r) => <option key={r.key} value={r.key}>{r.cars} ({inr(r.max)})</option>)}
      </select></label>
  );
  const question = (c: Car) => {
    const chosen = moved[c.id] ?? (c.picked ? c.row : null);
    const rows = data.rows.filter((r) => c.ask!.choices.includes(r.key));
    return (
      <label className="move ask" key={c.id}><span><b>{name(c)}</b><small>{c.ask!.reason}</small></span>
        <select aria-label={`Offer for ${name(c)}`} value={chosen ?? '__'} onChange={(e) => setMoved({ ...moved, [c.id]: e.target.value })}>
          {chosen === null ? <option value="__">Choose</option> : null}
          {c.ask!.choices.includes('') ? <option value="">No offer in this letter</option> : null}
          {rows.map((r) => <option key={r.key} value={r.key}>{r.cars} ({inr(r.max)})</option>)}
        </select></label>
    );
  };
  const use = () => void act.run(async () => {
    await post(`/scheme-letters/${id}/apply`, { picks: changes.map((c) => ({ id: c.id, row: moved[c.id] })), keep });
    setMoved({});
    reload();
    window.scrollTo(0, 0);
  });
  const open = () => void file.run(async () => {
    const { mime, base64 } = await get<{ mime: string; base64: string }>(`/scheme-letters/${id}/file`);
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), (x) => x.charCodeAt(0))], { type: mime }));
    const a = Object.assign(document.createElement('a'), { href: url, download: data.fileName });
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
  return (
    <Page title={`Schemes: ${kindName(data.kind)}`} back="#/schemes" action={<button className="btn" disabled={file.busy} onClick={open}>Download the letter</button>}>
      <Problem text={file.error} />
      <p>{day(data.from)} to {day(data.to)}, cars made in {data.year}{data.kind === 'EV' ? ` and ${data.year - 1}` : ''}{data.region ? `, region ${data.region}` : ''}. {used ? <b>In use since {when(data.appliedAt)}, by {data.appliedByName}.</b> : data.status === 'OLD' ? 'An earlier letter. It is no longer used.' : <b>Not used yet. Check it, then press Use this letter.</b>}</p>
      <section className="card">
        <h2>What the app has read</h2>
        <p>{data.rows.length - wrong.length} of {data.rows.length} lines add up to the Max offer printed in the letter. {data.cars.filter((c) => lineOf(c) !== '').length} of your {data.cars.length} cars get an offer.</p>
        {wrong.length ? <p className="notice">{wrong.map(model).join('; ')}: the amounts do not add up to the Max offer. These lines are not used. Compare them with the letter.</p> : null}
        {data.notes.map((n) => <p className="notice" key={n}>{n}</p>)}
        {strange.map((r) => <p className="notice" key={r.key}>{model(r)}: the app does not know the word &quot;{r.unknown}&quot;. Check the cars of this line below.</p>)}
        {data.otherYears ? <p className="muted">{data.otherYears} cars of other years are not changed.</p> : null}
        {data.cars.some((c) => c.ask && (!c.picked || moved[c.id] !== undefined)) ? <div className="asks"><h3>{used ? 'Please answer for these cars' : 'Please answer before this letter is used'}</h3><p className="muted">The price list does not say enough for the app to choose the offer. Your answer is kept for the next letter.</p>{data.cars.filter((c) => c.ask && (!c.picked || moved[c.id] !== undefined)).map(question)}</div> : null}
        {without.length ? <details className="more-fields"><summary>Cars without an offer: {without.length}</summary><p className="muted">The letter does not name them. Offers for companies and SSS can still count.</p>{without.map(line)}</details> : null}
      </section>
      <h2 className="group">Offers by car <span>{data.rows.length}</span></h2>
      <p className="muted">Press a line to see its amounts and cars. To move a car, choose another line beside it.</p>
      {data.rows.length === 0 ? <Empty>No offers.</Empty> : null}
      <div className="offers">
        {data.rows.map((r) => {
          const cars = on(r.key);
          return (
            <details className={`card offer ${r.addsUp ? '' : 'wrong'}`} key={r.key}>
              <summary><b>{model(r)}</b><small>{r.addsUp ? `Up to ${inr(r.max)}` : 'Not used'}, {cars.length ? `${cars.length} ${cars.length === 1 ? 'car' : 'cars'}` : 'no such car in your price list'}</small></summary>
              <dl>{r.amounts.map((a) => [<dt key={a.code}>{a.label}{a.until ? <small> until {day(a.until)}</small> : null}</dt>, <dd key={`${a.code}-d`}>{inr(a.amount)}</dd>])}<dt><b>Max offer</b></dt><dd><b>{inr(r.max)}</b></dd></dl>
              {r.onlyOne ? <p className="muted">Only one of exchange, scrap and loyalty.</p> : null}
              {cars.map(line)}
            </details>
          );
        })}
      </div>
      {data.offers.length ? <section className="card"><h2>Companies, SSS and banks</h2><p className="muted">Only one of these for each customer. SBI YONO can be added to them.</p>{data.offers.map((o) => <details className="more-fields" key={o.label}><summary>{o.label}</summary><dl>{o.lines.map((l, i) => [<dt key={i}>{l.model}</dt>, <dd key={`${i}-d`}>{inr(l.amount)}</dd>])}</dl></details>)}</section> : null}
      {data.others.length && !used ? (
        <section className="card"><h2>Old offers that are not in this letter</h2><p className="muted">They are taken away. Tick those that still count.</p>
          <div className="checks">{data.others.map((o) => <label className="check" key={o.code}><input type="checkbox" checked={keep.includes(o.code)} onChange={(e) => setKeep(e.target.checked ? [...keep, o.code] : keep.filter((x) => x !== o.code))} /><span>Keep {o.label}</span><small>{o.cars} cars</small></label>)}</div>
        </section>
      ) : null}
      {!used || changes.length || waiting.length || act.error ? (
        <div className="savebar">
          <Problem text={act.error} />
          {waiting.length ? <span>Answer {waiting.length === 1 ? 'the question' : `${waiting.length} questions`} above.</span> : null}
          {early ? <span>Starts on {day(data.from)}. It is saved; use it on that day.</span> : null}
          {used && changes.length ? <button className="btn" disabled={act.busy} onClick={() => setMoved({})}>Undo</button> : null}
          <button className="btn main" disabled={act.busy || early || waiting.length > 0 || (used && !changes.length)} onClick={use}>{act.busy ? 'Saving…' : used ? `Save ${changes.length} ${changes.length === 1 ? 'change' : 'changes'}` : 'Use this letter'}</button>
        </div>
      ) : null}
    </Page>
  );
}
