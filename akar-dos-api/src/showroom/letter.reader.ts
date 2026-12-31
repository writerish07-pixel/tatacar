/**
 * Understands Tata's monthly scheme letter. Pure: gets the words and table
 * borders of the PDF, returns the schemes, the dates and the rules. It never
 * guesses an amount: a row that does not add up to its own "Max offer" is marked.
 */
export interface LetterPage {
  words: Array<{ s: string; x: number; y: number; w: number }>;
  /** Horizontal borders: from x, to x, height. */
  h: number[][];
  /** Vertical borders: x, from height, to height. */
  v: number[][];
}
export type Kind = 'PV' | 'EV';
export interface LetterAmount { code: string; label: string; amount: number; until?: string }
export interface LetterRow {
  /** Same words, same key: next month's letter keeps the corrections of this one. */
  key: string;
  model: string;
  cars: string;
  amounts: LetterAmount[];
  max: number;
  addsUp: boolean;
  /** The customer gets only one of exchange, scrap and loyalty. */
  onlyOne: boolean;
}
export interface LetterOffer { code: string; label: string; model: string; fuel: string; amount: number }
export interface Letter { kind: Kind; from: string; to: string; region: string; year: number; rows: LetterRow[]; offers: LetterOffer[]; notes: string[] }

export class LetterError extends Error {}

export const CODE = {
  CONSUMER: 'DISCOUNT:CONSUMER', INTERVENTION: 'DISCOUNT:INTERVENTION', EXCHANGE: 'DISCOUNT:EXCHANGE', SCRAP: 'DISCOUNT:EXCHANGE SCRAP',
  MORE_EXCHANGE: 'DISCOUNT:ADDITIONAL EXCHANGE', MORE_SCRAP: 'DISCOUNT:ADDITIONAL EXCHANGE SCRAP',
  LOYALTY: 'DISCOUNT:LOYALTY', ICE_TO_EV: 'DISCOUNT:ICE TO EV', EV_TO_EV: 'DISCOUNT:EV TO EV',
  TOP_30: 'DISCOUNT:CORPORATE TOP 20', TOP_10: 'DISCOUNT:CORPORATE TOP 10', FOCUS: 'DISCOUNT:MSME', SOLAR: 'DISCOUNT:SOLAR',
  SSS_GROUP: 'DISCOUNT:SSS TATA GROUP', SSS_REFERRAL: 'DISCOUNT:SSS REFERRAL', YONO: 'DISCOUNT:SBI YONO',
} as const;
export const LOYALTIES: string[] = [CODE.LOYALTY, CODE.ICE_TO_EV, CODE.EV_TO_EV];

/** 15,000 or 1,45,000 or 500; a dash means nothing. A year is not an amount. */
const AMOUNT = /^(?!20[2-4]\d$)(?:\d{1,3}(?:,\d{2,3})+|\d{3,6}|0|-|–|nil|na)$/i;
const NEAR = 1.5;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** "TML Share (Post GST)", but not "Shop Share Smile". */
const isShare = (heads: string[] | undefined) => /^(tml|tmpvl|tpeml?|dealer|dlr)share/.test(squash(heads?.[0] ?? ''));
const amountOf = (s: string) => Number(s.replace(/,/g, '')) || 0;
const date = (day: string, month: string, year: number) => {
  const m = MONTHS.indexOf(month.slice(0, 3).toLowerCase());
  const d = new Date(Date.UTC(year, m, Number(day)));
  return m >= 0 && d.getUTCDate() === Number(day) ? d.toISOString().slice(0, 10) : '';
};

type Words = LetterPage['words'];
/** Words in reading order; pieces of one word that the PDF cut in two are joined again. */
function lines(words: Words): string[] {
  const rows: Words[] = [];
  for (const w of [...words].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.find((r) => Math.abs(r[0].y - w.y) <= 3);
    if (row) row.push(w); else rows.push([w]);
  }
  return rows.map((r) => r.sort((a, b) => a.x - b.x).reduce((s, w, i) => s + (i && w.x - (r[i - 1].x + r[i - 1].w) > 0.8 ? ' ' : '') + w.s, ''));
}
const textOf = (words: Words) => lines(words).join(' ').replace(/\s+/g, ' ').trim();

interface Cell { left: number; right: number; top: number; bottom: number; text: string }
/** The table cell around a point, or null outside a table. */
function cellAt(p: LetterPage, x: number, y: number): Cell | null {
  const across = p.h.filter(([a, b]) => a - NEAR <= x && b + NEAR >= x).map((l) => l[2]);
  const upright = p.v.filter(([, a, b]) => a - NEAR <= y && b + NEAR >= y).map((l) => l[0]);
  const top = Math.min(...across.filter((n) => n > y));
  const bottom = Math.max(...across.filter((n) => n <= y));
  const left = Math.max(...upright.filter((n) => n <= x));
  const right = Math.min(...upright.filter((n) => n > x));
  if (![top, bottom, left, right].every(Number.isFinite)) return null;
  const inside = p.words.filter((w) => { const mid = w.x + w.w / 2; return mid > left && mid < right && w.y + 2 > bottom && w.y + 2 < top; });
  return { left, right, top, bottom, text: textOf(inside) };
}

/** What stands above a column, nearest first, without the amounts between. */
function headings(p: LetterPage, cell: Cell): string[] {
  const x = (cell.left + cell.right) / 2;
  const found: string[] = [];
  let y = cell.top + 2;
  for (let i = 0; i < 60; i++) {
    const c = cellAt(p, x, y);
    if (!c || c.right - c.left > 480) break;
    if (c.text && !AMOUNT.test(c.text) && !found.includes(c.text)) found.push(c.text);
    y = c.top + 2;
  }
  return found;
}

interface TableRow { page: number; y: number; labels: string[]; labelHeads: string[]; amounts: number[]; /** Numbers in the row, also those not alone in a cell. */ count: number; heads: string[][] }
function tableRows(pages: LetterPage[]): TableRow[] {
  const rows: TableRow[] = [];
  let before: TableRow | undefined;
  pages.forEach((p, page) => {
    const byHeight: Words[] = [];
    for (const w of p.words.filter((x) => AMOUNT.test(x.s)).sort((a, b) => b.y - a.y || a.x - b.x)) {
      const row = byHeight.find((r) => Math.abs(r[0].y - w.y) <= 3);
      if (row) row.push(w); else byHeight.push([w]);
    }
    for (const row of byHeight) {
      // Only a number that is alone in its cell is an amount.
      const alone = row.sort((a, b) => a.x - b.x).map((w) => ({ w, c: cellAt(p, w.x + w.w / 2, w.y + 2) })).filter((x): x is { w: Words[number]; c: Cell } => x.c?.text === x.w.s);
      if (alone.length === 0) continue;
      const cells = alone.map((x) => x.c);
      const labels: string[] = [];
      const labelHeads: string[] = [];
      let c: Cell | null = cells[0];
      const y = alone[0].w.y + 2;
      while (c) {
        c = cellAt(p, c.left - NEAR - 1, y);
        if (c) { labels.unshift(c.text); labelHeads.unshift(headings(p, c).join(' ')); }
      }
      if (labels.length === 0) continue;
      const read: TableRow = { page, y, labels, labelHeads, count: row.length, amounts: alone.map((x) => amountOf(x.w.s)), heads: cells.map((x) => headings(p, x)) };
      // A table that goes on to the next page has no headings there.
      if (before && before.page === page - 1 && read.amounts.length === before.amounts.length && read.heads.every((h) => h.length === 0)) Object.assign(read, { heads: before.heads, labelHeads: before.labelHeads });
      before = read;
      rows.push(read);
    }
  });
  return rows;
}

function column(heads: string[], end: string): { code: string; label: string; until?: string } | 'max' {
  const h = squash(heads.join(' '));
  const till = /valid\s*till\s*(\d{1,2})\s*(?:st|nd|rd|th)?\s*([a-z]{3})/i.exec(heads.join(' '));
  let until = till ? date(till[1], till[2], Number(end.slice(0, 4))) : '';
  // A letter from December into January.
  if (until > end) until = date(till![1], till![2], Number(end.slice(0, 4)) - 1);
  const is = (code: string, label: string) => ({ code, label, ...(until ? { until } : {}) });
  if (h.includes('maxoffer')) return 'max';
  if (h.includes('additional') && h.includes('scrap')) return is(CODE.MORE_SCRAP, 'Additional scrap bonus');
  if (h.includes('additional') && h.includes('exchange')) return is(CODE.MORE_EXCHANGE, 'Additional exchange bonus');
  if (h.includes('loyalty') && h.includes('icetoev')) return is(CODE.ICE_TO_EV, 'Loyalty, petrol or diesel to EV');
  if (h.includes('loyalty') && h.includes('evtoev')) return is(CODE.EV_TO_EV, 'Loyalty, EV to EV');
  if (h.includes('loyalty')) return is(CODE.LOYALTY, 'Loyalty, owns a Tata car');
  if (h.includes('intervention')) return is(CODE.INTERVENTION, 'Intervention offer');
  if (h.includes('scrap')) return is(CODE.SCRAP, 'Exchange with scrap');
  if (h.includes('exchange')) return is(CODE.EXCHANGE, 'Exchange bonus');
  if (h.includes('greenbonus')) return is(CODE.CONSUMER, 'Green bonus');
  if (h.includes('consumer') || h.includes('cash')) return is(CODE.CONSUMER, 'Consumer offer');
  const name = (heads[0] ?? '').replace(/[*#]/g, '').trim() || 'Other offer';
  return is(`DISCOUNT:${name.toUpperCase()}`, name);
}

function check(amounts: LetterAmount[], max: number): { addsUp: boolean; onlyOne: boolean } {
  const at = (code: string) => amounts.find((a) => a.code === code)?.amount ?? 0;
  const oldCar = Math.max(at(CODE.EXCHANGE) + at(CODE.MORE_EXCHANGE), at(CODE.SCRAP) + at(CODE.MORE_SCRAP));
  const loyalty = Math.max(...LOYALTIES.map(at));
  const special: string[] = [CODE.EXCHANGE, CODE.MORE_EXCHANGE, CODE.SCRAP, CODE.MORE_SCRAP, ...LOYALTIES];
  const base = amounts.filter((a) => !special.includes(a.code)).reduce((s, a) => s + a.amount, 0);
  const both = base + oldCar + loyalty;
  const one = base + Math.max(oldCar, loyalty);
  return { addsUp: max === both || max === one, onlyOne: max === one && one !== both };
}

function offerName(text: string): { code: string; label: string; known: boolean } {
  const found = knownOffer(text);
  if (found) return { ...found, known: true };
  const name = text.replace(/[*#]/g, '').trim() || 'Other offer';
  return { code: `DISCOUNT:${name.toUpperCase()}`, label: name, known: false };
}
function knownOffer(text: string): { code: string; label: string } | null {
  const h = squash(text);
  if (h.includes('solar')) return { code: CODE.SOLAR, label: 'Solar rooftop' };
  if (h.includes('referral') || h.includes('supershare')) return { code: CODE.SSS_REFERRAL, label: 'SSS referral (Super Share)' };
  if (h.includes('tatagroup') || h.includes('powerof12')) return { code: CODE.SSS_GROUP, label: 'SSS Tata Group (Power of 12)' };
  if (h.includes('focus')) return { code: CODE.FOCUS, label: 'Focus corporate, doctors, MSME' };
  if (/top30|top20|alliance/.test(h)) return { code: CODE.TOP_30, label: 'Corporate, top 30 or alliance' };
  if (/toi|top10/.test(h)) return { code: CODE.TOP_10, label: 'Trust of India (government) or regional top 10' };
  if (h.includes('yono')) return { code: CODE.YONO, label: 'SBI YONO customer' };
  return null;
}

export function readLetter(pages: LetterPage[]): Letter {
  const all = pages.map((p) => lines(p.words).join('\n')).join('\n').replace(/[’‘]/g, "'");
  const flat = all.replace(/\s+/g, ' ');
  const st = '\\s*(?:st|nd|rd|th)?\\s*';
  const span = new RegExp(`(\\d{1,2})${st}([a-z]{3,9})?\\s*(?:to|-|–)\\s*(\\d{1,2})${st}([a-z]{3,9})\\s*'?\\s*(20\\d\\d|\\d\\d)\\b`, 'i').exec(flat);
  if (!/scheme/i.test(flat) || !span) throw new LetterError('This does not look like a Tata scheme letter: no scheme dates were found');
  const endYear = Number(span[5]) % 100 + 2000;
  const to = date(span[3], span[4], endYear);
  let from = date(span[1], span[2] ?? span[4], endYear);
  if (from > to) from = date(span[1], span[2] ?? span[4], endYear - 1);
  if (!from || !to) throw new LetterError('The dates of the scheme could not be read');
  const kind: Kind = /TPEM|Electric Mobility/i.test(flat) ? 'EV' : 'PV';

  const letter: Letter = { kind, from, to, region: /valid for\s*:\s*([A-Z0-9]+)/i.exec(flat)?.[1] ?? '', year: 0, rows: [], offers: [], notes: [] };
  for (const r of tableRows(pages)) {
    const joined = squash(r.heads.flat().join(' '));
    if (joined.includes('maxoffer')) {
      const columns = r.heads.map((h) => column(h, to));
      const at = columns.indexOf('max');
      const max = r.amounts[at];
      const amounts = columns.flatMap((c, i) => (c === 'max' || r.amounts[i] === 0 ? [] : [{ ...c, amount: r.amounts[i] }]));
      const twice = new Set(amounts.map((a) => a.code)).size !== amounts.length;
      const [model, cars] = [r.labels.at(-2) ?? '', r.labels.at(-1) ?? ''];
      const done = check(amounts, max);
      const my = /MY\s*'?(\d\d)\b/i.exec(r.labelHeads.join(' '));
      if (my) letter.year = 2000 + Number(my[1]);
      letter.rows.push({ key: `${squash(model)}|${cars.toLowerCase().replace(/[^a-z0-9+]/g, '')}`, model, cars, amounts, max, ...done, addsUp: done.addsUp && !twice && model !== '' });
      continue;
    }
    if (r.count > 9) continue; // The dealer's share of each scheme: the same amounts again.
    const labels = r.labels.filter(Boolean); // The frame of the page is not a column.
    if (labels.length === 0) continue;
    r.heads.forEach((h, i) => {
      if (isShare(h) || r.amounts[i] === 0 || !/discount|offer|bonus/i.test(h.join(' '))) return;
      const shares = [r.heads[i + 1], r.heads[i + 2]].every(isShare);
      if (shares && r.amounts[i + 1] + r.amounts[i + 2] !== r.amounts[i]) {
        letter.notes.push(`${h.join(', ')}, ${labels[0]}: the shares of Tata and the dealer do not add up. Not used.`);
        return;
      }
      // A small table without a title of its own takes the heading above it.
      const above = pages[r.page].words.filter((w) => w.y > r.y);
      const title = h.length > 1 ? h.slice(1).join(' ') : knownOffer(h[0]) ? h[0] : (lines(above).reverse().find((l) => /yono|\b(discount|offer|scheme)s?$/i.test(l) && !/upfront|corporate discount$/i.test(l)) ?? h[0]);
      const { code, label, known } = offerName(title);
      if (!known && !letter.notes.some((n) => n.startsWith(`${label}:`))) letter.notes.push(`${label}: a new kind of offer. Check it below.`);
      letter.offers.push({ code, label, model: labels[0], fuel: labels.length > 1 && !/20\d\d/.test(labels[1]) ? labels[1] : 'All', amount: r.amounts[i] });
    });
  }
  // Two lines with the same words cannot be told apart.
  for (const r of letter.rows) if (letter.rows.some((x) => x !== r && x.key === r.key)) r.addsUp = false;
  if (letter.rows.length === 0) throw new LetterError('The table with "Max offer" was not found in this letter. If it is a picture inside the PDF, the app cannot read it');
  if (!letter.year) letter.year = endYear;
  return letter;
}
