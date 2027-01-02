import { CODE, type Letter, type LetterRow, LOYALTIES } from './letter.reader';
import type { PriceLine } from './pricing.engine';

/** Finds the cars of the price list that each line of a scheme letter speaks of. */
export interface Car { model: string; fuel: string; variant: string; modelYear?: number }

const TRIMS = 'smart|pure|creative|adventure|accomplished|fearless|empowered|x[emtz]a?';
const first = (s: string) => s.toLowerCase().split(/[\s\d]/)[0];

interface Traits { base: string; plus: boolean; option: string; auto: boolean; a: boolean; l: boolean; dk: boolean; x: boolean; camo: boolean; battery: number; old: boolean }
/** A fact the price list left out, filled in only while the scheme screen asks. */
export interface Assume { old?: boolean; battery?: number; auto?: boolean; size?: 'LR' | 'MR' }
/** What a variant name of the price list says: "Nexon Pure + PS AMT 1.2" is Pure+, PS, automatic. */
export function traits(car: Car, all: Car[], assume: Assume = {}): Traits {
  const v = car.variant.replace(/\s*\+\s*/g, '+ ').replace(/\s+/g, ' ');
  const trim = new RegExp(`(?:^|[^a-z])(${TRIMS})(\\+)?(?![a-z])\\s*(.*)$`, 'i').exec(v);
  const rest = trim?.[3] ?? '';
  const word = trim?.[1].toLowerCase() ?? '';
  const xTrim = /^x[emtz]/.test(word);
  const newer = (s: string) => /\b\d\.0\b/.test(s.replace(/^[a-z]+/i, ' '));
  const family = all.filter((c) => first(c.model) === first(car.model) && (c.fuel === 'Electric') === (car.fuel === 'Electric'));
  const model = first(car.model);
  // 19.2 kWh is the Tiago EV medium-range pack. Whole numbers are 24, 25, 30, 35, 40, 63 and 75.
  let battery = car.fuel === 'Electric' ? Number(/(?<![\d.])(19\.2|[1-9]\d)(?![\d.])/.exec(v)?.[1] ?? 0) : 0;
  if (battery === 19.2) battery = 19;
  // Sierra EV Pure and Pure S are only 63 kWh; Empowered A is only 75 kWh. Adventure and Empowered need the number.
  if (car.fuel === 'Electric' && model === 'sierra' && !battery) {
    if (word === 'pure') battery = 63;
    else if (word === 'empowered' && /^A(?![A-Za-z])/.test(rest)) battery = 75;
  }
  // Outgoing Tiago EV: XE is only medium range, XZ+ is only long range. XT is sold as both.
  if (car.fuel === 'Electric' && model === 'tiago' && !battery && !/\b(LR|MR)\b/i.test(v)) {
    if (word === 'xe') battery = 19;
    else if (word === 'xz') battery = 24;
  }
  // Punch EV: the 2026 car is 30 or 40 kWh and uses the same trim names as the outgoing car.
  // Outgoing stock is named with 25, 35, MR or LR. A bare "Smart" is the old car only when the
  // price list shows other old Punch EV cars and no 30 or 40 kWh car. Punch petrol: Smart arrived
  // with the facelift; Creative left with it. Tiago petrol keeps XE/XT/XZ on the outgoing car.
  const punchOldMark = (s: string) => /\b(25|35|MR|LR|outgoing)\b/i.test(s);
  const punchNewMark = (s: string) => /\b(30|40)\b/.test(s) || newer(s);
  const punchEvOld = () => {
    if (battery === 30 || battery === 40 || punchNewMark(v)) return false;
    // Cars made in 2025 are the outgoing Punch EV. The 2026 car arrived in February 2026.
    if (car.modelYear !== undefined && car.modelYear <= 2025) return true;
    if (battery === 25 || battery === 35 || punchOldMark(v)) return true;
    // Smart of the old car had no long-range version, so the price list often leaves MR out.
    return word === 'smart' && !family.some((c) => punchNewMark(c.variant)) && family.some((c) => punchOldMark(c.variant));
  };
  const old = assume.old ?? (car.fuel === 'Electric' && model === 'punch' ? punchEvOld()
    : model === 'punch' && car.fuel !== 'Electric' && word === 'smart' ? false
    : model === 'punch' && car.fuel !== 'Electric' && word === 'creative' ? true
    : xTrim || (!newer(v) && family.some((c) => newer(c.variant))));
  if (assume.battery !== undefined) battery = assume.battery;
  return {
    base: xTrim ? word.slice(0, 2) : word, plus: Boolean(trim?.[2]),
    option: /^PS/.test(rest) ? 'ps' : /^S(?![a-z])/.test(rest) && !/^ST/.test(rest) ? 's' : '',
    auto: assume.auto ?? (/AMT|DCA|AT(?![A-Z])/.test(v) || /^x[emtz]a$/.test(word)), a: /^A(?![A-Za-z])/.test(rest), l: /(?:^|\s)L(?:\(O\))?(?![A-Za-z])/.test(rest), dk: /DK/.test(v), x: /(?:^|\s)X(?![A-Za-z])/.test(rest), camo: /camo/i.test(v),
    battery, old,
  };
}

interface Clause { base?: string; plus?: boolean; option?: string; auto?: boolean; a?: boolean; l?: boolean; dk?: boolean; x?: boolean; camo?: boolean; size?: 'LR' | 'MR'; battery?: number; exact?: boolean }
const FILLER = /\b(all|pls?|variants?|family|families|remaining|of|and|only|the|ev|petrol|cng|diesel|ice|electric|transmission|manual|automatic|mt|amt|at|dca|lr|mr|outgoing|mce|new|non|legend|camo|my\d\d)\b/gi;

/** One kind of car: "Pure+ A (MT, AMT)", "Creative MT Family", "Legend PLs". Unknown words come back so that a person can look. */
function clause(raw: string, exact: boolean): { c: Clause; unknown: string } {
  const text = raw.trim();
  const c: Clause = {};
  let rest = text;
  const take = (re: RegExp, then: (m: RegExpExecArray) => void) => { const m = re.exec(rest); if (m) { then(m); rest = rest.replace(re, ' '); } };
  take(new RegExp(`(?<![a-z])(${TRIMS})(?![a-z])\\s*(\\+)?`, 'i'), (m) => {
    c.base = m[1].toLowerCase().slice(0, /^x/i.test(m[1]) ? 2 : undefined);
    if (m[2]) c.plus = true; else if (exact) c.plus = false;
    take(/(?<![a-z])(PS|S|A)(?![a-z])/i, (o) => { if (/^a$/i.test(o[1])) c.a = true; else c.option = o[1].toLowerCase(); });
    if (exact && !c.option) c.option = '';
  });
  take(/(?<![a-z])X(?![a-z])/i, () => { c.x = true; });
  take(/(?<![a-z])DK(?![a-z])/i, () => { c.dk = true; });
  take(/(?<![a-z])(L|Legend)(?![a-z])/i, () => { c.l = true; });
  take(/\bcamo\b/i, () => { c.camo = true; });
  take(/\b(LR|MR)\b/i, (m) => { c.size = m[1].toUpperCase() as 'LR' | 'MR'; });
  take(/(?<![\d.])([1-9]\d)(?![\d.])/, (m) => { c.battery = Number(m[1]); });
  const [mt, at] = [/\b(mt|manual)\b/i.test(text), /\b(amt|at|dca|automatic)\b/i.test(text)];
  if (mt !== at) c.auto = at;
  const unknown = rest.replace(FILLER, ' ').replace(/[^a-z]+/gi, ' ').trim();
  return { c, unknown };
}

const parts = (text: string) => text.split(/,|&|\/|\band\b/i).map((p) => p.trim()).filter(Boolean);
export interface Wanted { model: string; fuel: string[]; electric: boolean; old?: boolean; any: Clause[]; not: Clause[]; rest: boolean; unknown: string[] }

/** Reads the words of one line of the letter, such as "Nexon Petrol Manual Transmission (Smart+, Pure)". */
export function wanted(model: string, cars: string, electric: boolean): Wanted {
  const whole = `${model} ${cars}`;
  const w: Wanted = { model: first(model.trim() || cars.trim()), electric, fuel: [], any: [], not: [], rest: /\bremaining\b/i.test(cars), unknown: [] };
  if (/\boutgoing\b/i.test(whole)) w.old = true; else if (/\bMCE\b/i.test(whole)) w.old = false;
  if (/petrol/i.test(cars)) w.fuel.push('Petrol');
  if (/\bcng\b/i.test(cars)) w.fuel.push('CNG');
  if (/diesel|\bD$/i.test(cars.trim())) w.fuel.push('Diesel');
  const plain = (s: string) => s.replace(new RegExp(`\\b${w.model}\\b`, 'gi'), ' ').replace(/(?<=[a-z])\+(?=(?:empowered|accomplished|adventure|fearless|creative|pure))/gi, ' & ').replace(/\b\d\.0\b/g, ' ').replace(/\bD$/i, ' ');
  const add = (list: Clause[], text: string, exact: boolean) => {
    for (const p of parts(text)) {
      const { c, unknown } = clause(p, exact && !/famil(y|ies)/i.test(p));
      if (unknown) w.unknown.push(unknown);
      if (Object.keys(c).length > 0) list.push(c);
    }
  };
  let main = plain(cars);
  let listed: string | undefined;
  main = main.replace(/\(([^()]*)\)/g, (_, inside: string) => {
    const out = /^\s*(?:excl(?:uding|\.)?|except|without|w\/o|non)\b\s*(.*)$/i.exec(inside);
    if (out) add(w.not, out[1], true);
    else if (/^[\s,]*(?:(?:mt|amt|at|dca)[\s,]*)+$/i.test(inside)) return /\bmt\b/i.test(inside) && /\b(amt|at|dca)\b/i.test(inside) ? ' ' : ` ${inside} `;
    else listed = inside;
    return ' ';
  });
  main = main.replace(/\bnon\s+(\w+)/i, (_, name: string) => { add(w.not, name, true); return ' '; });
  const commas = listed?.includes(',');
  if (listed !== undefined) add(w.any, listed, Boolean(commas));
  // "Manual Transmission (Smart+, Pure)": the words outside hold for each car inside.
  const { c: outer, unknown } = listed === undefined ? { c: {} as Clause, unknown: '' } : clause(main, false);
  if (listed === undefined) add(w.any, main, false);
  else {
    if (unknown) w.unknown.push(unknown);
    w.any = (w.any.length ? w.any : [{}]).map((c) => ({ ...outer, ...c }));
  }
  if (w.rest) w.any = [];
  return w;
}

const LONG_RANGE: Record<string, number> = { tiago: 24, punch: 35, nexon: 40 };
function fits(c: Clause, t: Traits, car: Car, assume: Assume = {}): boolean {
  if (c.base !== undefined && c.base !== t.base) return false;
  if (c.plus !== undefined && c.plus !== t.plus) return false;
  if (c.option !== undefined && c.option !== t.option) return false;
  for (const k of ['auto', 'a', 'l', 'dk', 'x', 'camo'] as const) if (c[k] !== undefined && c[k] !== t[k]) return false;
  if (c.battery !== undefined && c.battery !== t.battery) return false;
  if (c.size) {
    const says = assume.size ?? /\b(LR|MR)\b/.exec(car.variant)?.[1] ?? (t.battery ? (t.battery >= (LONG_RANGE[first(car.model)] ?? 0) ? 'LR' : 'MR') : '');
    if (says !== c.size) return false;
  }
  return true;
}

/** How closely a line describes a car; -1 when it does not. Pure+ A is closer than Pure+ Family. */
export function closeness(w: Wanted, car: Car, all: Car[], assume: Assume = {}): number {
  if (first(car.model) !== w.model || (car.fuel === 'Electric') !== w.electric || (w.fuel.length > 0 && !w.fuel.includes(car.fuel))) return -1;
  const t = traits(car, all, assume);
  if (w.old !== undefined && w.old !== t.old) return -1;
  if (w.not.some((c) => fits(c, t, car, assume))) return -1;
  if (w.any.length === 0) return w.rest ? 0 : 1;
  const hits = w.any.filter((c) => fits(c, t, car, assume));
  return hits.length ? 1 + Math.max(...hits.map((c) => (['base', 'a', 'l', 'dk', 'x', 'camo', 'size', 'battery', 'auto'] as const).filter((k) => c[k] !== undefined && c[k] !== false).length)) : -1;
}

function best(rows: LetterRow[], car: Car, all: Car[], electric: boolean, assume: Assume = {}): { row: LetterRow | null; tied: LetterRow[] } {
  const scored = rows.map((row) => ({ row, score: row.addsUp ? closeness(wanted(row.model, row.cars, electric), car, all, assume) : -1 })).filter((s) => s.score >= 0);
  const top = Math.max(...scored.map((s) => s.score));
  const tied = scored.filter((s) => s.score === top).sort((a, b) => a.row.max - b.row.max).map((s) => s.row);
  return { row: tied[0] ?? null, tied };
}

/** For each car the line of the letter that fits best. Two equal lines: the smaller offer, and the car is named so that a person can check. */
export function assign(rows: LetterRow[], cars: Car[], electric: boolean): Array<{ row: LetterRow | null; doubt: boolean }> {
  return cars.map((car) => {
    const hit = best(rows, car, cars, electric);
    return { row: hit.row, doubt: hit.tied.length > 1 && hit.tied[0].max !== hit.tied.at(-1)!.max };
  });
}

const gearbox = (variant: string) => /\b(MT|AMT|AT|DCA|manual|automatic)\b/i.test(variant);
const range = (variant: string) => /\b(LR|MR)\b/i.test(variant);

/** Facts the price list left out, and the values that would change the offer. */
function gaps(car: Car, all: Car[], electric: boolean): Array<{ reason: string; tries: Assume[] }> {
  const t = traits(car, all);
  const model = first(car.model);
  const found: Array<{ reason: string; tries: Assume[] }> = [];
  if (electric && car.fuel === 'Electric' && model === 'punch') {
    const marked = t.battery === 25 || t.battery === 35 || t.battery === 30 || t.battery === 40 || /\b(25|35|30|40|MR|LR|outgoing)\b/i.test(car.variant) || (car.modelYear !== undefined && car.modelYear <= 2025);
    if (!marked) found.push({ reason: 'The price list does not say if this Punch EV is the outgoing car or the 2026 car.', tries: [{ old: true }, { old: false }] });
    const smart = t.base === 'smart';
    const knownNew = t.battery === 30 || t.battery === 40 || /\b(30|40)\b/.test(car.variant);
    if (!smart && !knownNew && !range(car.variant) && t.battery !== 25 && t.battery !== 35) {
      found.push({ reason: 'The price list does not say if this Punch EV is medium range or long range.', tries: [{ size: 'MR', battery: 25 }, { size: 'LR', battery: 35 }] });
    }
  }
  if (electric && car.fuel === 'Electric' && model === 'tiago' && t.base === 'xt' && !range(car.variant) && !t.battery) {
    found.push({ reason: 'Tiago EV XT is sold as medium range and as long range. The price list does not say which.', tries: [{ size: 'MR', battery: 19 }, { size: 'LR', battery: 24 }] });
  }
  if (electric && car.fuel === 'Electric' && model === 'sierra' && !t.battery && (t.base === 'adventure' || (t.base === 'empowered' && !t.a))) {
    found.push({ reason: 'The price list does not say if this Sierra EV is 63 kWh or 75 kWh.', tries: [{ battery: 63 }, { battery: 75 }] });
  }
  if (!electric && !gearbox(car.variant) && !/^x[emtz]a$/i.test(t.base)) {
    found.push({ reason: 'The price list does not say if this car is manual or automatic.', tries: [{ auto: false }, { auto: true }] });
  }
  return found;
}

export interface Ask { reason: string; choices: string[] }

const combinations = (gaps: Array<{ tries: Assume[] }>) => gaps.reduce<Assume[]>((list, gap) => list.flatMap((have) => gap.tries.map((one) => ({ ...have, ...one }))), [{}]);
const tiedLines = (hit: { tied: LetterRow[] }) => hit.tied.length > 1 && hit.tied[0].max !== hit.tied.at(-1)!.max;

/** When the letter can give this car more than one offer, the scheme screen asks which one. */
export function clarify(rows: LetterRow[], car: Car, all: Car[], electric: boolean): Ask | null {
  const open = gaps(car, all, electric);
  const read = (assume: Assume) => {
    const hit = best(rows, car, all, electric, assume);
    const tied = tiedLines(hit);
    return { hit, tied, key: tied ? hit.tied.map((row) => row.key).sort().join('|') : (hit.row?.key ?? '') };
  };
  const outcomes = combinations(open).map(read);
  const keys = [...new Set(outcomes.map((one) => one.key))];
  const tied = outcomes.some((one) => one.tied);
  if (keys.length < 2 && !tied) return null;
  // A fact matters when, with the other missing facts filled in, changing it changes the offer.
  const reasons = open.filter((gap, i) => combinations(open.filter((_, j) => j !== i)).some((base) => new Set(gap.tries.map((one) => read({ ...base, ...one }).key)).size > 1)).map((gap) => gap.reason);
  if (tied) reasons.push('This car fits two lines of the letter.');
  const choices = [...new Set(outcomes.flatMap((one) => (one.tied ? one.hit.tied : one.hit.row ? [one.hit.row] : []).map((row) => row.key)))];
  if (outcomes.some((one) => !one.tied && !one.hit.row)) choices.push('');
  return { reason: reasons.join(' ') || 'This car fits two lines of the letter.', choices };
}

/** The price lines a car gets from its line of the letter and from the corporate, SSS and bank tables. */
export function schemeLines(letter: Letter, row: LetterRow | null, car: Car, all: Car[]): PriceLine[] {
  const electric = letter.kind === 'EV';
  const has = (code: string) => row?.amounts.some((a) => a.code === code) ?? false;
  const oldCar: string[] = [CODE.EXCHANGE, CODE.SCRAP, CODE.MORE_EXCHANGE, CODE.MORE_SCRAP];
  const lines: PriceLine[] = (row?.amounts ?? []).map((a) => {
    const line: PriceLine = { code: a.code, label: a.label, kind: 'DISCOUNT', amount: a.amount, optional: true, ends: letter.to, ...(a.until ? { until: a.until } : {}) };
    if (a.code === CODE.EXCHANGE || a.code === CODE.SCRAP) line.group = 'EXCHANGE';
    const main = a.code === CODE.MORE_EXCHANGE ? CODE.EXCHANGE : a.code === CODE.MORE_SCRAP ? CODE.SCRAP : '';
    // Without a main offer the additional one is the only offer for the old car.
    if (main) Object.assign(line, has(main) ? { needs: [main] } : { group: 'EXCHANGE', label: main === CODE.SCRAP ? 'Scrap bonus' : 'Exchange bonus' });
    if (LOYALTIES.includes(a.code)) Object.assign(line, { group: 'LOYALTY', ...(row!.onlyOne ? { not: oldCar.filter(has) } : {}) });
    return line;
  });
  const stated = row ? wanted(row.model, row.cars, electric).old : undefined;
  for (const o of letter.offers) {
    const w = wanted(o.model, /^all$/i.test(o.fuel) ? o.model : `${o.model} ${o.fuel}`, electric);
    if (closeness(w, car, all, stated === undefined ? {} : { old: stated }) < 0 || lines.some((l) => l.code === o.code)) continue;
    lines.push({ code: o.code, label: o.label, kind: 'DISCOUNT', amount: o.amount, optional: true, ends: letter.to, ...(o.code === CODE.YONO ? {} : { group: 'CORPORATE' as const }) });
  }
  return lines;
}
