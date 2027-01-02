import { useEffect, useMemo, useState } from 'react';
import { post } from '../api';
import { cascade, Dropdowns, type Chosen, type Level } from '../cascade';
import { accessoriesFor, coloursOf, emi, freeOf, NO_COLOUR, useCatalog, type Line, type Price } from '../catalog';
import { Choice, day, Empty, Field, go, inr, isoDay, Loader, Page, Problem, useAction, useLoad } from '../ui';
import { AccessoryPicker, BillTable, type Breakdown, type Finance, type Quotation } from './Quotations';

type Option = Price & { colour: string; free: number };
const stockNote = (free: number) => (free ? `${free} free` : 'waiting list');
const CAR: Array<Level<Option>> = [
  { key: 'model', label: 'Model', of: (r) => [r.model.toLowerCase(), r.model] },
  { key: 'fuel', label: 'Fuel', of: (r) => [r.fuel.toLowerCase(), r.fuel] },
  { key: 'variant', label: 'Variant', of: (r) => [r.variant.toLowerCase(), r.variant] },
  { key: 'year', label: 'Year', of: (r) => [String(r.modelYear), String(r.modelYear)] },
  { key: 'colour', label: 'Colour', of: (r) => [r.colour.toLowerCase(), r.colour === NO_COLOUR ? 'Not decided yet' : `${r.colour} (${stockNote(r.free)})`] },
];

/** Keeps only choices this car has and whose conditions are met, and always one type of registration. */
function tidy(lines: Line[], codes: string[]): string[] {
  let left = codes.filter((c) => lines.some((l) => l.code === c));
  const rto = lines.filter((l) => l.group === 'RTO');
  if (rto.length && !rto.some((l) => left.includes(l.code))) left = [...left, rto[0].code];
  return left.filter((c) => { const needs = lines.find((l) => l.code === c)!.needs; return !needs || needs.some((n) => left.includes(n)); });
}
const startWith = (lines: Line[]) => tidy(lines, [
  ...lines.filter((l) => l.group === 'INSURANCE').map((l) => l.code),
  // Cash offers of the letter apply to every retail of that car. Exchange, loyalty and corporate stay optional.
  ...lines.filter((l) => l.code === 'DISCOUNT:CONSUMER' || l.code === 'DISCOUNT:INTERVENTION').map((l) => l.code),
]);
const digits = (s: string) => s.replace(/[^\d.]/g, '');

export function QuoteBuilder({ leadId, from }: { leadId: string; from?: string }) {
  const old = useLoad<Quotation>(from ? `/quotations/${from}` : null);
  const lead = useLoad<{ name: string; model: string; fuel: string }>(`/leads/${leadId}`);
  const cat = useCatalog();
  if (!lead.data || !cat.data || (from && !old.data)) {
    return <Page title="Quotation" back={`#/leads/${leadId}`}><Loader error={lead.error || cat.error || old.error} onRetry={() => { lead.reload(); cat.reload(); old.reload(); }} /></Page>;
  }
  if (cat.data.prices.length === 0) return <Page title="Quotation" back={`#/leads/${leadId}`}><Empty>There is no price list yet. The GM must upload it in Upload lists.</Empty></Page>;
  return <Form leadId={leadId} lead={lead.data} cat={cat.data} old={old.data} />;
}

function Form({ leadId, lead, cat, old }: { leadId: string; lead: { name: string; model: string; fuel: string }; cat: NonNullable<ReturnType<typeof useCatalog>['data']>; old: Quotation | null }) {
  const before = old?.choices;
  const [chosen, setChosen] = useState<Chosen>((): Chosen => (old
    ? { model: old.model.toLowerCase(), fuel: old.fuel.toLowerCase(), variant: old.variant.toLowerCase(), year: String(old.modelYear), colour: old.colour.toLowerCase() }
    : { model: lead.model.toLowerCase(), fuel: lead.fuel.toLowerCase() }));
  const [picks, setPicks] = useState<string[] | null>(before?.chosenCodes ?? null);
  const [extra, setExtra] = useState(before?.additionalDiscount ? String(before.additionalDiscount) : '');
  const [sss, setSss] = useState(before?.sss ? String(before.sss) : '');
  const [accs, setAccs] = useState<string[]>(before?.accessoryIds ?? []);
  const [loan, setLoan] = useState<Finance | null>(old?.finance ?? null);
  const [preview, setPreview] = useState<{ key: string; bill: (Breakdown & { needsApproval: boolean }) | null; error: string }>({ key: '', bill: null, error: '' });
  const save = useAction();

  // One row for every car and colour the dealer sells; the dropdowns narrow it down.
  const rows = useMemo<Option[]>(() => cat.prices.flatMap((p) => [...coloursOf(cat, p), { colour: NO_COLOUR, free: 0 }].map((c) => ({ ...p, ...c }))), [cat]);
  const picked = cascade(rows, CAR, chosen);
  const item = picked.value.year ? picked.rows[0] : undefined;
  const priceId = item?.id ?? '';
  const colour = item && picked.value.colour ? item.colour : '';
  const loaded = useLoad<Line[]>(priceId ? `/prices/${priceId}` : null);
  const lines = loaded.data;

  const codes = useMemo(() => (lines ? (picks ? tidy(lines, picks) : startWith(lines)) : []), [lines, picks]);
  const items = item ? accessoriesFor(cat.accessories, item) : [];
  const accIds = accs.filter((a) => items.some((x) => x.id === a));
  const body = { priceListId: priceId, colour, chosenCodes: codes, additionalDiscount: Number(extra || 0), sss: lines?.some((l) => l.code.startsWith('DISCOUNT:SSS')) ? 0 : Number(sss || 0), accessoryIds: accIds };
  const key = priceId && lines ? JSON.stringify({ ...body, colour: 'any' }) : '';
  useEffect(() => {
    if (!key) return;
    let stale = false;
    const t = window.setTimeout(() => {
      post<Breakdown & { needsApproval: boolean }>('/quotations/preview', JSON.parse(key)).then(
        (bill) => { if (!stale) setPreview({ key, bill, error: '' }); },
        (e: Error) => { if (!stale) setPreview({ key, bill: null, error: e.message }); },
      );
    }, 200);
    return () => { stale = true; window.clearTimeout(t); };
  }, [key]);
  const bill = preview.key === key ? preview.bill : null;
  // The last price stays on screen while the next one is worked out.
  const shown = bill ?? (priceId && !preview.error ? preview.bill : null);

  const has = (code: string) => codes.includes(code);
  const all = lines ?? [];
  const group = (g: Line['group']) => all.filter((l) => l.group === g);
  /** A new choice takes away what cannot be given together with it. */
  const set = (next: string[]) => {
    const fresh = next.filter((c) => !codes.includes(c));
    const against = (a: string, b: string) => all.find((l) => l.code === a)?.not?.includes(b) || all.find((l) => l.code === b)?.not?.includes(a);
    setPicks(tidy(all, next.filter((c) => fresh.includes(c) || !fresh.some((f) => against(f, c)))));
  };
  const swap = (g: Line['group'], code: string) => set([...codes.filter((c) => all.find((l) => l.code === c)?.group !== g), ...(code ? [code] : [])]);
  const oneOf = (g: Line['group'], label: string, none: string | null) => {
    const list = group(g);
    if (!list.length) return null;
    return <Choice label={label} value={list.find((l) => has(l.code))?.code ?? ''} onChange={(v) => swap(g, v)} options={[...(none ? [{ value: '', label: none }] : []), ...list.map((l) => ({ value: l.code, label: l.label, note: `${inr(l.amount)}${l.until ? `, until ${day(l.until)}` : ''}` }))]} />;
  };
  const checks = (list: Line[]) => list.length ? (
    <div className="checks">{list.map((l) => <label className="check" key={l.code}><input type="checkbox" checked={has(l.code)} onChange={(e) => set(e.target.checked ? [...codes, l.code] : codes.filter((c) => c !== l.code))} /><span>{l.label}</span><small>{inr(l.amount)}{l.until ? `, until ${day(l.until)}` : ''}</small></label>)}</div>
  ) : null;
  const met = (l: Line) => !l.needs || l.needs.some(has);
  const schemes = all.filter((l) => l.kind === 'DISCOUNT' && !l.group && met(l));
  const letterEnds = all.find((l) => l.ends)?.ends;
  const eitherOr = all.some((l) => l.not?.length);
  const ownSss = !all.some((l) => l.code.startsWith('DISCOUNT:SSS'));
  const anyDiscount = all.some((l) => l.kind === 'DISCOUNT');
  const other = all.filter((l) => l.kind === 'CHARGE' && !l.group && l.optional);
  const insurance = group('INSURANCE')[0];
  const cod = group('RTO_EXTRA').filter(met)[0];
  const loanReady = !loan || loan.bank.trim().length > 1;
  const monthly = loan ? emi(loan) : 0;
  const accTotal = items.filter((a) => accIds.includes(a.id)).reduce((s, a) => s + Number(a.price), 0);
  const blocked = !bill || !colour || !loanReady || save.busy;
  const submit = () => void save.run(async () => { const q = await post<{ id: string }>(`/leads/${leadId}/quotations`, { ...body, finance: loan ? { ...loan, amount: loan.amount || undefined, months: loan.months || undefined, rate: loan.rate || undefined } : undefined }); go(`#/quotations/${q.id}`); });
  const why = !priceId ? 'Choose the car.' : !colour ? 'Choose a colour, or "Not decided yet".' : !loanReady ? 'Choose the bank.' : preview.key === key && preview.error ? preview.error : '';

  return (
    <Page title={`Quotation for ${lead.name}`} back={old ? `#/quotations/${old.id}` : `#/leads/${leadId}`}>
      <div className="cols quote">
        <div>
          <section className="card">
            <h2>Car</h2>
            <Dropdowns rows={rows} levels={CAR} chosen={chosen} onChange={setChosen} />
            {item ? <p className="muted">Ex-showroom price <b>{inr(item.exShowroom)}</b>. {colour && colour !== NO_COLOUR ? `${stockNote(item.free)} in ${colour}.` : `${freeOf(cat, item)} free of this variant.`}</p> : <p className="muted">Every model, variant and colour in the price list is in the lists above. Free stock is shown for each colour.</p>}
            <details className="more-fields" open>
              <summary>Available stock</summary>
              <StockList cat={cat} onPick={setChosen} />
            </details>
          </section>
          {item && !lines ? <Loader error={loaded.error} onRetry={loaded.reload} /> : null}
          {item && lines ? (
            <>
              <section className="card">
                <h2>Discounts</h2>
                {letterEnds ? (letterEnds < isoDay()
                  ? <p className="notice">The scheme letter ended on {day(letterEnds)}. Ask the GM whether these schemes still count before you promise them.</p>
                  : <p className="muted">Schemes until {day(letterEnds)}. The car must be billed by then.{eitherOr ? ' On this car: only one of exchange, scrap and loyalty.' : ''}</p>) : null}
                {oneOf('EXCHANGE', 'Old car', 'No old car')}
                {schemes.length ? <fieldset className="field"><legend>Schemes</legend>{checks(schemes)}</fieldset> : null}
                {oneOf('CORPORATE', ownSss ? 'Corporate offer' : 'Corporate or SSS offer', 'None')}
                {oneOf('LOYALTY', 'Loyalty', 'None')}
                {!anyDiscount ? <p className="muted">No scheme is running on this car.</p> : null}
                <div className="grid2">
                  <Field label="Additional discount (₹)"><input inputMode="decimal" value={extra} placeholder="0" onChange={(e) => setExtra(digits(e.target.value))} /></Field>
                  {ownSss ? <Field label="SSS (₹)"><input inputMode="decimal" value={sss} placeholder="0" onChange={(e) => setSss(digits(e.target.value))} /></Field> : null}
                </div>
                {bill?.needsApproval ? <p className="notice">This is above your limit for this car. You can still give the quotation. A senior approves it when the customer books.</p> : null}
              </section>
              <section className="card">
                <h2>Registration and insurance</h2>
                {oneOf('RTO', 'Registration', null)}
                {cod ? <Choice label="Scrap certificate" value={has(cod.code) ? 'US' : 'SELF'} onChange={(v) => set(v === 'US' ? [...codes, cod.code] : codes.filter((c) => c !== cod.code))} options={[{ value: 'SELF', label: 'Customer brings it' }, { value: 'US', label: 'We arrange it', note: inr(cod.amount) }]} /> : null}
                {insurance ? <Choice label="Insurance" value={has(insurance.code) ? 'US' : 'SELF'} onChange={(v) => set(v === 'US' ? [...codes, insurance.code] : codes.filter((c) => c !== insurance.code))} options={[{ value: 'US', label: 'From us', note: inr(insurance.amount) }, { value: 'SELF', label: "Customer's own" }]} /> : <p className="muted">The price list has no insurance for this car.</p>}
                {insurance && has(insurance.code) && group('ADDON').length ? <fieldset className="field"><legend>Insurance add-ons</legend>{checks(group('ADDON'))}</fieldset> : null}
              </section>
              <section className="card">
                <h2>Extras</h2>
                {oneOf('WARRANTY', 'Extended warranty', 'None')}
                {oneOf('COATING', 'Coating', 'None')}
                {checks(other)}
                <details className="more-fields" open={accIds.length > 0 && accIds.length < 5 ? true : undefined}>
                  <summary>Accessories {accIds.length ? `(${accIds.length}, ${inr(accTotal)})` : `(${items.length} to choose from)`}</summary>
                  <AccessoryPicker value={accIds} onChange={setAccs} items={items} />
                </details>
              </section>
              <section className="card">
                <h2>Payment</h2>
                <Choice label="How will the customer pay?" value={loan?.by ?? ''} onChange={(v) => setLoan(v ? { ...loan, by: v as Finance['by'], bank: v === loan?.by ? loan.bank : '' } : null)} options={[{ value: '', label: 'Own money' }, { value: 'SHOWROOM', label: 'Loan through us' }, { value: 'OWN_BANK', label: 'Loan from own bank' }]} />
                {loan ? (
                  <>
                    <div className="grid2">
                      <Field label="Bank">{loan.by === 'SHOWROOM'
                        ? <select value={loan.bank} onChange={(e) => setLoan({ ...loan, bank: e.target.value })}><option value="" disabled>Choose</option>{cat.banks.map((b) => <option key={b}>{b}</option>)}</select>
                        : <input value={loan.bank} maxLength={80} onChange={(e) => setLoan({ ...loan, bank: e.target.value })} />}</Field>
                      {([['amount', 'Loan amount (₹)'], ['months', 'Months'], ['rate', 'Interest per year (%)']] as const).map(([k, label]) => (
                        <Field key={k} label={label}><input inputMode="decimal" type="number" min={0} step={k === 'rate' ? 0.01 : 1} value={loan[k] ?? ''} onChange={(e) => setLoan({ ...loan, [k]: e.target.value ? Number(e.target.value) : undefined })} /></Field>
                      ))}
                    </div>
                    {monthly ? <p>About <b>{inr(Math.round(monthly))}</b> a month{shown && loan.amount && loan.amount < shown.total ? <>. Down payment <b>{inr(shown.total - loan.amount)}</b></> : null}. The bank decides the final figures.</p> : null}
                  </>
                ) : null}
              </section>
            </>
          ) : null}
        </div>
        <section className={`card sticky ${shown && !bill ? 'busy' : ''}`} id="price">
          <h2>Price</h2>
          {shown ? <BillTable b={shown} /> : null}
          {why ? <p className="muted">{why}</p> : null}
          <Problem text={save.error} />
          <button className="btn main wide" disabled={blocked} onClick={submit}>{save.busy ? 'Saving…' : 'Save quotation'}</button>
        </section>
      </div>
      {shown ? (
        <div className="paybar noprint">
          <button className="plain" onClick={() => document.getElementById('price')?.scrollIntoView({ behavior: 'smooth' })}><small>On-road total</small><b>{inr(shown.total)}</b></button>
          <button className="btn main" disabled={blocked} onClick={submit}>{save.busy ? 'Saving…' : 'Save'}</button>
        </div>
      ) : null}
    </Page>
  );
}

/** Every priced car and colour, with the free stock of that model, variant and colour. */
function StockList({ cat, onPick }: { cat: NonNullable<ReturnType<typeof useCatalog>['data']>; onPick: (c: Chosen) => void }) {
  const lines = cat.prices.flatMap((p) => coloursOf(cat, p).map((c) => ({ ...p, ...c })));
  if (!lines.length) return <p className="muted">No colour is listed for this choice. Upload the colour list, or choose Not decided yet.</p>;
  return (
    <div className="rows stockpick">
      {lines.map((c) => (
        <button type="button" className="row" key={`${c.id}|${c.colour}`} onClick={() => onPick({ model: c.model.toLowerCase(), fuel: c.fuel.toLowerCase(), variant: c.variant.toLowerCase(), year: String(c.modelYear), colour: c.colour.toLowerCase() })}>
          <span><b>{c.model} {c.variant}</b><small>{c.fuel}, {c.modelYear}, {c.colour}</small></span>
          <small className="right">{stockNote(c.free)}</small>
        </button>
      ))}
    </div>
  );
}
