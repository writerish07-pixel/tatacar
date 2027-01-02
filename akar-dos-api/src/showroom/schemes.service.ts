import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, PriceListItem, SchemeLetter } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedUser } from '../common/types';
import { SALES_SIDE } from './access';
import { detectType, type UploadedDoc } from './documents.service';
import type { ApplyLetterDto } from './dto';
import { assign, clarify, schemeLines, wanted } from './letter.match';
import { CODE, type Letter, LetterError, type LetterPage, readLetter } from './letter.reader';
import { PRICE_COLUMNS, variantKey } from './pricing.columns';
import type { PriceLine } from './pricing.engine';
import { type Work, WorkService } from './work.service';

const kindName = (kind: string) => (kind === 'EV' ? 'electric' : 'petrol, diesel and CNG');
/** Today in India, as 2026-12-31. */
export const today = (now = Date.now()): string => new Date(now + 5.5 * 3600000).toISOString().slice(0, 10);
/** Offers whose last day is over are no longer offered. */
export const running = (lines: PriceLine[], on = today()): PriceLine[] => lines.filter((l) => !l.until || l.until >= on);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const dayName = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const carKey = (c: { model: string; fuel: string; variant: string; modelYear: number }) => `${c.model}|${c.fuel}|${variantKey(c.variant)}|${c.modelYear}`.toLowerCase();
/** Letters saved before the year was part of the key. */
const oldCarKey = (c: { model: string; fuel: string; variant: string }) => `${c.model}|${c.fuel}|${variantKey(c.variant)}`.toLowerCase();
const linesOf = (p: { lines: Prisma.JsonValue }) => p.lines as unknown as PriceLine[];
const OURS = new Set<string>(Object.values(CODE));
/** Schemes that come from a letter, this one or an earlier one. */
const fromLetter = (l: PriceLine) => l.kind === 'DISCOUNT' && (OURS.has(l.code) || Boolean(l.ends));
type Picks = Record<string, string>;
type Placed = { item: PriceListItem; key: string; doubt: boolean; picked: boolean; ask: { reason: string; choices: string[] } | null };

@Injectable()
export class SchemesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly work: WorkService,
  ) {}

  list() {
    return this.prisma.schemeLetter.findMany({ omit: { content: true, read: true, picks: true }, orderBy: { uploadedAt: 'desc' }, take: 40 });
  }

  async file(id: string): Promise<{ mime: string; base64: string }> {
    const letter = await this.prisma.schemeLetter.findUnique({ where: { id }, select: { content: true } });
    if (!letter) throw new NotFoundException('Scheme letter not found');
    return { mime: 'application/pdf', base64: Buffer.from(letter.content).toString('base64') };
  }

  async upload(actor: AuthenticatedUser, pages: string, name: string, file: UploadedDoc | undefined): Promise<{ id: string }> {
    if (!file?.buffer?.length || detectType(file.buffer) !== 'application/pdf') throw new BadRequestException('Choose the scheme letter as a PDF file');
    const read = this.read(pages);
    return this.work.run(actor, async (w) => {
      const last = await w.tx.schemeLetter.findFirst({ where: { kind: read.kind, status: 'ACTIVE' }, select: { picks: true } });
      const keys = new Set(read.rows.map((r) => r.key));
      // A correction made last month counts again when the letter still has the same line.
      const picks = Object.fromEntries(Object.entries((last?.picks ?? {}) as Picks).filter(([, row]) => keys.has(row)));
      await w.tx.schemeLetter.deleteMany({ where: { kind: read.kind, status: 'DRAFT' } });
      const { id } = await w.tx.schemeLetter.create({
        data: {
          kind: read.kind, startsOn: new Date(read.from), endsOn: new Date(read.to), fileName: name.slice(0, 200), content: new Uint8Array(file.buffer),
          read: read as unknown as Prisma.InputJsonValue, picks, uploadedByName: actor.name,
        },
        select: { id: true },
      });
      await w.record('scheme_letter.uploaded', 'scheme_letter', id, { kind: read.kind, from: read.from, to: read.to, rows: read.rows.length });
      return { id };
    });
  }

  private read(json: string): Letter {
    let pages: LetterPage[];
    const numbers = (list: unknown) => Array.isArray(list) && list.length < 20000 && list.every((l) => Array.isArray(l) && l.length === 3 && l.every((n) => Number.isFinite(n)));
    try {
      pages = JSON.parse(json) as LetterPage[];
    } catch {
      throw new BadRequestException('The letter could not be read. Try again');
    }
    const good = Array.isArray(pages) && pages.length <= 60 && pages.every((p) => p && numbers(p.h) && numbers(p.v) && Array.isArray(p.words) && p.words.length < 20000
      && p.words.every((x) => typeof x?.s === 'string' && [x.x, x.y, x.w].every((n) => Number.isFinite(n))));
    if (!good) throw new BadRequestException('The letter could not be read. Try again');
    try {
      return readLetter(pages);
    } catch (err) {
      if (err instanceof LetterError) throw new BadRequestException(err.message);
      throw err;
    }
  }

  private async open(tx: Prisma.TransactionClient, id: string) {
    const row = await tx.schemeLetter.findUnique({ where: { id }, omit: { content: true } });
    if (!row) throw new NotFoundException('Scheme letter not found');
    return row;
  }

  /** Every car of the letter's kind and year, with the line of the letter it belongs to. */
  private async place(tx: Prisma.TransactionClient, row: Omit<SchemeLetter, 'content'>, more: Picks = {}): Promise<{ letter: Letter; cars: Placed[]; otherYears: number }> {
    const letter = row.read as unknown as Letter;
    const all = await tx.priceListItem.findMany({ where: { active: true, fuel: row.kind === 'EV' ? 'Electric' : { not: 'Electric' } }, orderBy: [{ model: 'asc' }, { fuel: 'asc' }, { exShowroom: 'asc' }] });
    // Consumer tables are MY26. EV corporate, solar and SSS tables also name manufacturing year 2025.
    const items = all.filter((p) => p.modelYear === letter.year || (row.kind === 'EV' && p.modelYear === letter.year - 1));
    const picks: Picks = { ...(row.picks as Picks), ...more };
    const found = assign(letter.rows, items.filter((p) => p.modelYear === letter.year), row.kind === 'EV');
    const consumer = new Map(items.filter((p) => p.modelYear === letter.year).map((item, i) => [item.id, found[i]]));
    const yearCars = items.filter((p) => p.modelYear === letter.year);
    const cars = items.map((item) => {
      const pick = picks[carKey(item)] ?? picks[oldCarKey(item)];
      const picked = pick !== undefined && (pick === '' || letter.rows.some((r) => r.key === pick && r.addsUp));
      const hit = consumer.get(item.id);
      const ask = item.modelYear === letter.year ? clarify(letter.rows, item, yearCars, row.kind === 'EV') : null;
      // A question stays open until someone answers it. The letter is not guessed.
      if (ask && !picked) return { item, key: '', doubt: false, picked, ask };
      return { item, key: picked ? pick : (hit?.row?.key ?? ''), doubt: false, picked, ask: picked ? null : ask };
    });
    return { letter, cars, otherYears: all.length - items.length };
  }

  async view(id: string) {
    const row = await this.open(this.prisma, id);
    const { letter, cars, otherYears } = await this.place(this.prisma, row);
    const items = cars.map((c) => c.item);
    const offers = new Map<string, { label: string; lines: Array<{ model: string; amount: number }> }>();
    for (const o of letter.offers) {
      const group = offers.get(o.code) ?? { label: o.label, lines: [] };
      group.lines.push({ model: /^all$/i.test(o.fuel) ? o.model : `${o.model} (${o.fuel})`, amount: o.amount });
      offers.set(o.code, group);
    }
    const others = new Map<string, { code: string; label: string; cars: number }>();
    for (const l of items.flatMap(linesOf).filter((x) => x.kind === 'DISCOUNT' && !fromLetter(x))) others.set(l.code, { code: l.code, label: l.label, cars: (others.get(l.code)?.cars ?? 0) + 1 });
    return {
      id: row.id, kind: row.kind, status: row.status, from: letter.from, to: letter.to, region: letter.region, year: letter.year, fileName: row.fileName,
      uploadedAt: row.uploadedAt, uploadedByName: row.uploadedByName, appliedAt: row.appliedAt, appliedByName: row.appliedByName,
      rows: letter.rows.map(({ key, model, cars: words, amounts, max, addsUp, onlyOne }) => ({ key, model, cars: words, amounts, max, addsUp, onlyOne, unknown: wanted(model, words, row.kind === 'EV').unknown.join(', ') })),
      cars: cars.map(({ item, key, doubt, picked, ask }) => ({ id: item.id, model: item.model, fuel: item.fuel, variant: item.variant, modelYear: item.modelYear, row: key, doubt, picked, ask })),
      offers: [...offers.values()], others: [...others.values()], notes: letter.notes, otherYears,
    };
  }

  async apply(actor: AuthenticatedUser, id: string, dto: ApplyLetterDto): Promise<{ cars: number }> {
    return this.work.run(actor, async (w) => {
      await w.tx.$executeRaw`SELECT pg_advisory_xact_lock(7004)`;
      const row = await this.open(w.tx, id);
      const letter = row.read as unknown as Letter;
      if (letter.from > today()) throw new ConflictException(`This letter starts on ${dayName(letter.from)}. It is saved. Open it on that day and use it then`);
      const own = await w.tx.priceListItem.findMany({ where: { id: { in: dto.picks.map((p) => p.id) } } });
      const more: Picks = {};
      for (const p of dto.picks) {
        const item = own.find((x) => x.id === p.id);
        if (!item || (p.row !== '' && !letter.rows.some((r) => r.key === p.row && r.addsUp))) throw new BadRequestException('The price list changed. Open the letter again');
        more[carKey(item)] = p.row;
      }
      const { cars } = await this.place(w.tx, row, more);
      if (cars.length === 0) throw new BadRequestException(`There is no ${kindName(row.kind)} car of ${letter.year} in the price list. Upload the price list first`);
      const open = cars.filter((c) => c.ask && !c.picked);
      if (open.length) throw new BadRequestException(`Answer the question for ${open.length === 1 ? open[0].item.variant : `${open.length} cars`} before you use this letter`);
      const keep = new Set(dto.keep);
      await this.write(w.tx, letter, cars, (l) => fromLetter(l) || (row.status !== 'ACTIVE' && l.kind === 'DISCOUNT' && !keep.has(l.code)), true);
      await w.tx.schemeLetter.updateMany({ where: { kind: row.kind, status: 'ACTIVE', id: { not: id } }, data: { status: 'OLD' } });
      await w.tx.schemeLetter.update({ where: { id }, data: { status: 'ACTIVE', appliedAt: new Date(), appliedByName: actor.name, picks: { ...(row.picks as Picks), ...more } } });
      await w.finish('SCHEME_LETTER', row.kind);
      const covered = cars.filter((c) => c.key).length;
      await w.record('scheme_letter.applied', 'scheme_letter', id, { kind: row.kind, from: letter.from, to: letter.to, cars: covered });
      const sellers = await w.usersWithRole(SALES_SIDE);
      await w.notify(sellers.map((s) => s.id), 'INFO', `New schemes: ${kindName(row.kind)}`, `${dayName(letter.from)} to ${dayName(letter.to)}. New quotations use them. Make open quotations again.`);
      return { cars: covered };
    });
  }

  /** After a price upload: new cars get their schemes, and the letter counts over the scheme columns of the file. */
  async again(tx: Prisma.TransactionClient): Promise<string[]> {
    const notes: string[] = [];
    for (const row of await tx.schemeLetter.findMany({ where: { status: 'ACTIVE' }, omit: { content: true } })) {
      const { letter, cars } = await this.place(tx, row);
      await this.write(tx, letter, cars, fromLetter, false);
      const covered = cars.filter((c) => c.key).length;
      if (covered) notes.push(`${covered} ${kindName(row.kind)} cars take their schemes from the scheme letter of ${dayName(letter.from)}, not from this file.`);
    }
    return notes;
  }

  private async write(tx: Prisma.TransactionClient, letter: Letter, cars: Placed[], drop: (l: PriceLine) => boolean, fresh: boolean): Promise<void> {
    const items = cars.map((c) => c.item);
    const extra = new Set(letter.offers.map((o) => o.code));
    const place = (l: PriceLine) => { const i = PRICE_COLUMNS.findIndex((c) => c.code === l.code); return l.kind === 'DISCOUNT' && i < 0 ? 0.5 + PRICE_COLUMNS.findIndex((c) => c.code === CODE.SOLAR) : i < 0 ? PRICE_COLUMNS.length : i; };
    for (const { item, key } of cars) {
      const old = linesOf(item);
      const given = schemeLines(letter, letter.rows.find((r) => r.key === key) ?? null, item, items);
      // A car the letter does not mention keeps what a later price file says.
      const kept = old.filter((l) => (key || fresh ? !drop(l) : !extra.has(l.code)));
      const now = [...given, ...kept.filter((l) => !given.some((g) => g.code === l.code))];
      const lines = now.map((l) => { const needs = l.needs?.filter((n) => now.some((x) => x.code === n)); return l.kind === 'DISCOUNT' && l.needs ? { ...l, needs: needs?.length ? needs : undefined } : l; }).sort((a, b) => place(a) - place(b));
      if (JSON.stringify(lines) === JSON.stringify(old)) continue;
      await tx.priceListItem.update({ where: { id: item.id }, data: { lines: lines as unknown as Prisma.InputJsonValue }, select: { id: true } });
    }
  }

  /** Tata's letter goes on until the next one, but the claim may not. The owner and GM get a job. */
  async remind(w: Work): Promise<void> {
    const ended = await w.tx.schemeLetter.findMany({ where: { status: 'ACTIVE', endsOn: { lt: new Date(today()) } }, select: { kind: true, endsOn: true } });
    if (ended.length === 0) return;
    const people = await w.usersWithRole(['GM', 'OWNER']);
    for (const e of ended) await w.assign(people.map((p) => p.id), { type: 'SCHEME_LETTER', title: `Upload the new scheme letter: ${kindName(e.kind)}`, description: `The last one ended on ${dayName(iso(e.endsOn))}. Quotations still use it.`, entityType: 'schemes', entityId: e.kind });
  }
}
