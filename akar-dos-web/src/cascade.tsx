import { useState } from 'react';
import { type Catalog, coloursOf, eq, useCatalog } from './catalog';
import { Field, Loader } from './ui';

export interface Level<T> {
  key: string;
  label: string;
  /** The choice a row belongs to at this level: its value and its text. */
  of: (row: T) => [string, string] | null;
  /** Given: the level is only a filter, and this is the text for "no filter". */
  all?: string;
}
export type Chosen = Record<string, string>;

/** Each level offers only what fits the levels above it. A single possible answer fills itself in. */
export function cascade<T>(rows: T[], levels: Array<Level<T>>, chosen: Chosen) {
  let left = rows;
  let open = true;
  const value: Chosen = {};
  const fields = levels.map((level) => {
    const options = new Map<string, string>();
    if (open) for (const r of left) { const o = level.of(r); if (o && !options.has(o[0])) options.set(o[0], o[1]); }
    const asked = chosen[level.key];
    const v = asked && options.has(asked) ? asked : !level.all && options.size === 1 ? [...options.keys()][0] : '';
    value[level.key] = v;
    if (v) left = left.filter((r) => level.of(r)?.[0] === v);
    else if (!level.all) open = false;
    return { ...level, value: v, options: [...options] };
  });
  return { rows: left, fields, value, complete: open };
}

export function Dropdowns<T>({ rows, levels, chosen, onChange }: { rows: T[]; levels: Array<Level<T>>; chosen: Chosen; onChange: (c: Chosen) => void }) {
  const { fields, value } = cascade(rows, levels, chosen);
  return (
    <div className="grid2">
      {fields.map((f, i) => (f.all && f.options.length === 0 ? null : (
        <Field key={f.key} label={f.label}>
          <select value={f.value} required={!f.all} disabled={f.options.length === 0} onChange={(e) => onChange({ ...Object.fromEntries(levels.slice(0, i).map((l) => [l.key, value[l.key]])), [f.key]: e.target.value })}>
            <option value="" disabled={!f.all}>{f.all ?? 'Choose'}</option>
            {f.options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
          </select>
        </Field>
      )))}
    </div>
  );
}

const level = <T,>(key: string, label: string, get: (r: T) => string | number, all?: string): Level<T> => ({ key, label, all, of: (r) => [String(get(r)).toLowerCase(), String(get(r))] });
export const modelLevels = <T extends { model: string; fuel: string }>(all?: [string, string]): Array<Level<T>> => [level<T>('model', 'Model', (r) => r.model, all?.[0]), level<T>('fuel', 'Fuel', (r) => r.fuel, all?.[1])];
export const variantLevel = <T extends { variant: string }>(all?: string) => level<T>('variant', 'Variant', (r) => r.variant, all);
export const yearLevel = <T extends { modelYear: number }>() => level<T>('year', 'Year', (r) => r.modelYear);
export const colourLevel = <T extends { colour: string }>(all?: string) => level<T>('colour', 'Colour', (r) => r.colour, all);

type Seller = Catalog['staff'][number];
const post = (key: 'gm' | 'sm' | 'tl', label: string, all: string): Level<Seller> => ({ key, label, all, of: (s) => (s[key] ? [s[key].id, s[key].name] : null) });

/** GM, sales manager, team leader, then only their salespeople. Fills form fields "to" and "team". */
export function StaffPicker({ staff, nextInTurn = false }: { staff: Seller[]; nextInTurn?: boolean }) {
  const [chosen, setChosen] = useState<Chosen>({});
  const [to, setTo] = useState('');
  // A single GM is over everybody, so asking would only add a step.
  const manyGms = new Set(staff.map((s) => s.gm?.id).filter(Boolean)).size > 1;
  const levels = [...(manyGms ? [post('gm', 'General Manager', 'All')] : []), post('sm', 'Sales Manager', 'All'), post('tl', 'Team Leader', 'All')];
  const { rows, value } = cascade(staff, levels, chosen);
  const person = to === 'NEXT' || rows.some((s) => s.id === to) ? to : '';
  return (
    <>
      <Dropdowns rows={staff} levels={levels} chosen={chosen} onChange={(c) => { setChosen(c); if (to !== 'NEXT') setTo(''); }} />
      <input type="hidden" name="team" value={value.tl || value.sm || value.gm || ''} />
      <Field label="Salesperson">
        <select name="to" required value={person} onChange={(e) => setTo(e.target.value)}>
          <option value="" disabled>Choose</option>
          {nextInTurn ? <option value="NEXT">Next in turn</option> : null}
          {rows.map((s) => <option key={s.id} value={s.id}>{s.name}{s.role === 'TL' ? ' (Team Leader)' : ''}</option>)}
        </select>
      </Field>
    </>
  );
}

/** Colours of one exact car, for changing the colour of a booking. */
export function ColourField({ car }: { car: { model: string; fuel: string; variant: string; modelYear: number; colour: string } }) {
  const { data, error, reload } = useCatalog();
  if (!data) return <Loader error={error} onRetry={reload} />;
  const colours = coloursOf(data, car).filter((c) => !eq(c.colour, car.colour));
  return (
    <Field label="New colour" hint={colours.length ? 'A car held now is given up, and the best match is held instead' : 'This variant has no other colour in the price list or stock'}>
      <select name="colour" required defaultValue=""><option value="" disabled>Choose</option>{colours.map((c) => <option key={c.colour} value={c.colour}>{c.colour} ({c.free ? `${c.free} free` : 'waiting list'})</option>)}</select>
    </Field>
  );
}
