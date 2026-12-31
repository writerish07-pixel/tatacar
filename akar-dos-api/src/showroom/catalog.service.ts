import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, UserRole, type VehicleType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PasswordService } from '../auth/password.service';
import { lineOf, placeUnder } from '../common/reporting';
import type { AuthenticatedUser } from '../common/types';
import { coatingLines, colourName, modelName, PRICE_COLUMNS, variantKey } from './pricing.columns';
import type { PriceLine } from './pricing.engine';
import { BookingsService, listOf } from './bookings.service';
import { LeadsService } from './leads.service';
import { SETTING_NAMES, SettingsService } from './settings.service';
import { WorkService } from './work.service';

export const IMPORT_KINDS = ['prices', 'colours', 'accessories', 'coatings', 'banks', 'details', 'stock', 'staff', 'leads'] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];
type Cell = string | number | boolean | null | undefined;
type Row = Record<string, Cell>;
export interface ImportResult {
  added: number;
  updated: number;
  errors: Array<{ row: number; message: string }>;
  /** Things the dealer should know that are not mistakes in one row. */
  notes: string[];
}

const MODEL = ['model', 'modelname', 'ppl'];
const FUEL = ['fuel', 'fueltype'];
const VARIANT = ['variant', 'varient', 'productline'];
const firstWord = (s: string): string => s.trim().toLowerCase().split(/\s+/)[0];
const colourList = (s: string): string[] => [...new Map(s.split(/[,;|/]/).map((c) => c.trim()).filter(Boolean).map(colourName).map((c) => [c.toLowerCase(), c])).values()];

/** What one upload remembers from row to row. */
class Upload {
  readonly seen = new Set<string>();
  readonly models = new Set<string>();
  readonly colours = new Map<string, string[]>();
  readonly banks: string[] = [];
  readonly coatings: string[] = [];
  readonly details: Record<string, string> = {};
  prices: Array<{ id: string; model: string; fuel: string; variant: string; modelYear: number }> = [];
  private readonly byNote = new Map<string, string[]>();

  note(problem: string, what: string): void {
    this.byNote.set(problem, [...(this.byNote.get(problem) ?? []), what]);
  }
  notes(): string[] {
    return [...this.byNote].map(([problem, items]) => {
      const names = [...new Set(items)];
      return `${items.length} ${problem}: ${names.slice(0, 6).join(', ')}${names.length > 6 ? ` and ${names.length - 6} more` : ''}.`;
    });
  }
}

class RowError extends Error {}

/** Reads a row by any of its usual column names, ignoring case, spaces and dots. */
class RowReader {
  private readonly byKey = new Map<string, Cell>();
  constructor(readonly raw: Row) {
    for (const [k, v] of Object.entries(raw)) this.byKey.set(k.toLowerCase().replace(/[^a-z0-9]/g, ''), v);
  }
  text(...names: string[]): string {
    for (const n of names) {
      const v = this.byKey.get(n);
      if (v !== null && v !== undefined && String(v).trim() !== '') return String(v).trim().replace(/\s+/g, ' ');
    }
    return '';
  }
  has(...names: string[]): boolean {
    return names.some((n) => this.byKey.has(n));
  }
  /** Zero, blank and the ₹1 placeholder all mean that the car does not have it. */
  amount(...names: string[]): number {
    const s = this.text(...names).replace(/[₹,\s]/g, '');
    if (!s || /^(na|n\/a|nil|-)$/i.test(s)) return 0;
    const n = Number(s);
    if (!Number.isFinite(n) || n < 0) throw new RowError(`${names[0]} is not a number: ${s}`);
    return n <= 1 ? 0 : Math.round(n * 100) / 100;
  }
  /** Blank or zero: not filled in. Below zero: nothing may be given. */
  limit(...names: string[]): number | null {
    const n = Number(this.text(...names).replace(/[₹,\s]/g, ''));
    if (!Number.isFinite(n)) throw new RowError(`${names[0]} is not a number`);
    return n === 0 ? null : Math.max(0, n);
  }
  need(label: string, ...names: string[]): string {
    const v = this.text(...names);
    if (!v) throw new RowError(`${label} is missing`);
    return v;
  }
  number(label: string, ...names: string[]): number {
    const n = Number(this.need(label, ...names).replace(/[₹,\s]/g, ''));
    if (!Number.isFinite(n) || n < 0) throw new RowError(`${label} is not a number`);
    return n;
  }
  year(): number {
    const y = this.number('Year', 'year', 'modelyear', 'mfgyear', 'my', 'manufacturingyr', 'manufacturingyear');
    if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new RowError('Year is not valid');
    return y;
  }
  /** Accepts 2026-12-31 and 31/12/2026 (day first). */
  date(label: string, ...names: string[]): Date {
    const s = this.need(label, ...names);
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
    const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : dmy ? [dmy[3], dmy[2], dmy[1]] : [];
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (!y || Number.isNaN(date.getTime()) || date.getUTCMonth() !== Number(m) - 1) {
      throw new RowError(`${label} must look like 31/12/2026`);
    }
    return date;
  }
}

function vehicleType(r: RowReader, fuel: string): VehicleType {
  const given = r.text('vehicletype', 'type', 'segment').toUpperCase();
  if (given === 'EV') return 'EV';
  if (given === 'PV' || given === 'ICE') return 'PV';
  if (given) throw new RowError('Vehicle type must be EV or PV');
  return /^(ev|electric)$/i.test(fuel) ? 'EV' : 'PV';
}

const same = (value: string) => ({ equals: value, mode: 'insensitive' as const });

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly work: WorkService,
    private readonly passwords: PasswordService,
    private readonly bookings: BookingsService,
    private readonly leads: LeadsService,
    private readonly settings: SettingsService,
  ) {}

  /** Everything the dropdowns need. */
  async options() {
    const [prices, units, accessories, staff] = await Promise.all([
      this.prisma.priceListItem.findMany({ where: { active: true }, omit: { lines: true, salesCap: true, leaderCap: true, managerCap: true }, orderBy: [{ model: 'asc' }, { exShowroom: 'asc' }] }),
      this.prisma.inventoryUnit.groupBy({ by: ['vehicleType', 'model', 'fuel', 'variant', 'colour', 'modelYear', 'status'], where: { status: { not: 'DELIVERED' } }, _count: true }),
      this.prisma.accessory.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
      this.prisma.user.findMany({
        select: { id: true, name: true, role: true, status: true, vehicleType: true, teamLeaderId: true, managerId: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    const byId = new Map(staff.map((s) => [s.id, s]));
    const settings = await this.settings.get();
    return {
      prices,
      accessories,
      staff: staff
        .filter((s) => s.status === 'ACTIVE' && ['SALES', 'TL'].includes(s.role))
        .map((s) => ({ id: s.id, name: s.name, role: s.role, vehicleType: s.vehicleType, ...lineOf(s, byId) })),
      stock: units.map(({ _count, ...u }) => ({ ...u, count: _count })),
      cars: await this.cars(),
      bookingDocuments: listOf(settings.bookingDocuments),
      banks: settings.loanBanks.split('\n').map((b) => b.trim()).filter(Boolean),
      showrooms: [settings.companyAddress, ...settings.companyBranches.split('\n')].map((b) => b.trim()).filter(Boolean),
    };
  }

  /** What can be chosen for one car. Kept out of options(), which every phone loads often. */
  async priceLines(id: string): Promise<PriceLine[]> {
    const item = await this.prisma.priceListItem.findUnique({ where: { id }, select: { lines: true, active: true } });
    if (!item?.active) throw new BadRequestException('This car is no longer in the price list');
    return [...(item.lines as unknown as PriceLine[]), ...coatingLines((await this.settings.get()).coatings)];
  }

  /** Model and fuel pairs the dealer actually has a price or a car for. */
  async cars(): Promise<Array<{ model: string; fuel: string; vehicleType: VehicleType }>> {
    const select = { model: true, fuel: true, vehicleType: true } as const;
    const distinct: Array<'model' | 'fuel'> = ['model', 'fuel'];
    const [a, b] = await Promise.all([
      this.prisma.priceListItem.findMany({ where: { active: true }, select, distinct }),
      this.prisma.inventoryUnit.findMany({ where: { status: { not: 'DELIVERED' } }, select, distinct }),
    ]);
    const byKey = new Map([...b, ...a].map((c) => [`${c.model}|${c.fuel}`.toLowerCase(), c]));
    return [...byKey.values()].sort((x, y) => x.model.localeCompare(y.model) || x.fuel.localeCompare(y.fuel));
  }

  async stock() {
    const units = await this.prisma.inventoryUnit.findMany({
      where: { status: { not: 'DELIVERED' } },
      orderBy: { stockDate: 'asc' },
      include: { booking: { select: { id: true, number: true, lead: { select: { name: true } } } } },
    });
    const waiting = await this.prisma.booking.findMany({
      where: { status: 'ACTIVE', unitId: null, queuedAt: { not: null } },
      orderBy: { queuedAt: 'asc' },
      select: { id: true, number: true, model: true, fuel: true, variant: true, colour: true, modelYear: true, queuedAt: true, lead: { select: { name: true } } },
    });
    return { units, waiting };
  }

  async setUnitStatus(actor: AuthenticatedUser, id: string, status: 'AVAILABLE' | 'DEMO' | 'TRANSIT' | 'BLOCKED', reason: string) {
    return this.work.run(actor, async (w) => {
      await this.bookings.lockQueue(w.tx);
      const changed = await w.tx.inventoryUnit.updateMany({
        where: { id, status: { in: ['AVAILABLE', 'DEMO', 'TRANSIT', 'BLOCKED'] } },
        data: { status },
      });
      if (changed.count === 0) throw new BadRequestException('This car is allotted or delivered. Cancel or change the booking first.');
      await w.record('stock.status', 'inventory_unit', id, { status }, reason);
      await this.bookings.allotWaiting(w);
      await this.leads.releaseWaitingDrives(w);
      return { id, status };
    });
  }

  async import(actor: AuthenticatedUser, kind: ImportKind, rows: Row[], full = false): Promise<ImportResult> {
    const result: ImportResult = { added: 0, updated: 0, errors: [], notes: [] };
    const run: (this: CatalogService, a: AuthenticatedUser, r: RowReader, l: Upload) => Promise<'added' | 'updated' | null> = {
      prices: this.priceRow, colours: this.colourRow, accessories: this.accessoryRow, coatings: this.coatingRow, banks: this.bankRow, details: this.detailRow,
      stock: this.stockRow, staff: this.staffRow, leads: this.leadRow,
    }[kind];
    const list = new Upload();
    if (kind === 'prices') for (const raw of rows) list.models.add(firstWord(new RowReader(raw).text(...MODEL)));
    if (kind === 'stock' || kind === 'colours') list.prices = await this.prisma.priceListItem.findMany({ where: { active: true }, select: { id: true, model: true, fuel: true, variant: true, modelYear: true } });
    for (const [i, raw] of rows.entries()) {
      if (Object.values(raw).every((v) => v === null || v === undefined || String(v).trim() === '')) continue;
      try {
        const done = await run.call(this, actor, new RowReader(raw), list);
        if (done) result[done] += 1;
      } catch (err) {
        // Row 1 of the sheet is the heading.
        const known = err instanceof RowError || (typeof err === 'object' && err !== null && 'getStatus' in err);
        if (!known) throw err;
        result.errors.push({ row: i + 2, message: (err as Error).message });
      }
    }
    await this.finishUpload(actor, kind, list, full, result);
    result.notes.push(...list.notes());
    await this.work.run(actor, async (w) => {
      await w.record('import.done', 'import', kind, { added: result.added, updated: result.updated, errors: result.errors.length });
      if (kind === 'stock') {
        await this.bookings.allotWaiting(w);
        await this.leads.releaseWaitingDrives(w);
      }
    });
    return result;
  }

  private async stockRow(_actor: AuthenticatedUser, r: RowReader, list: Upload): Promise<'added' | 'updated'> {
    const vin = r.need('Chassis number', 'vin', 'chassisno', 'chassisnumber', 'chassis', 'vinno', 'chasisno').toUpperCase().replace(/\s/g, '');
    if (!/^[A-Z0-9]{6,20}$/.test(vin)) throw new RowError('Chassis number is not valid');
    const fuel = r.need('Fuel', ...FUEL);
    const given = r.text('status', 'stockstatus').toUpperCase().replace(/[\s-]/g, '_');
    const map: Record<string, 'AVAILABLE' | 'DEMO' | 'TRANSIT' | 'BLOCKED'> = {
      '': 'AVAILABLE', AVAILABLE: 'AVAILABLE', FREE: 'AVAILABLE', IN_YARD: 'AVAILABLE', DEMO: 'DEMO', TRANSIT: 'TRANSIT', IN_TRANSIT: 'TRANSIT', BLOCKED: 'BLOCKED',
      // Allotted to a customer in Tata's own system, so nobody here may promise it.
      ALLOCATED: 'BLOCKED', ALLOTTED: 'BLOCKED',
    };
    if (!map[given]) throw new RowError('Status must be Available, Demo, Transit or Blocked');
    const onTheWay = /transit/i.test(r.text('physicalstatus'));
    const status = map[given] === 'AVAILABLE' && onTheWay ? 'TRANSIT' : map[given];
    const modelYear = r.year();
    const written = { model: modelName(r.need('Model', ...MODEL)), variant: r.need('Variant', ...VARIANT) };
    // The stock sheet says Nexon EV 3.0 where the price list says Nexon. The price list's name is used.
    const alike = list.prices.filter((p) => p.fuel.toLowerCase() === fuel.toLowerCase() && variantKey(p.variant) === variantKey(written.variant) && firstWord(p.model) === firstWord(written.model));
    const price = alike.find((p) => p.modelYear === modelYear && p.model.toLowerCase() === written.model.toLowerCase()) ?? alike.find((p) => p.modelYear === modelYear) ?? alike[0];
    if (price?.modelYear !== modelYear) list.note('in stock but not in the price list, so they cannot be quoted', `${written.variant} ${modelYear}`);
    list.seen.add(vin);
    const data = {
      vehicleType: vehicleType(r, fuel),
      model: price?.model ?? written.model,
      fuel: price?.fuel ?? fuel,
      variant: price?.variant ?? written.variant,
      colour: colourName(r.need('Colour', 'colour', 'color', 'vccolor', 'colourname', 'colorname')),
      modelYear,
      stockDate: r.date('Stock date', 'stockdate', 'stockentrydate', 'date', 'receiveddate', 'tminvoicedate'),
      location: r.text('location', 'yard') || null,
      keyNumber: r.text('keynumber', 'keyno') || null,
      ...(r.text('engineno', 'enginenumber') ? { engineNo: r.text('engineno', 'enginenumber').toUpperCase() } : {}),
    };
    const existing = await this.prisma.inventoryUnit.findUnique({ where: { vin } });
    if (!existing) {
      await this.prisma.inventoryUnit.create({ data: { vin, ...data, status } });
      return 'added';
    }
    if (existing.status === 'ALLOCATED' || existing.status === 'DELIVERED') {
      const changed = (['model', 'fuel', 'variant', 'colour'] as const).some((k) => existing[k].toLowerCase() !== data[k].toLowerCase());
      if (changed) throw new RowError(`Car ${vin} is already ${existing.status.toLowerCase()}; its model, fuel, variant and colour cannot change`);
      await this.prisma.inventoryUnit.update({ where: { vin }, data: { location: data.location, keyNumber: data.keyNumber, engineNo: data.engineNo } });
      return 'updated';
    }
    // Tata's sheet does not know which cars the showroom uses for test drives.
    const next = existing.status === 'DEMO' && r.has('physicalstatus') && status !== 'BLOCKED' ? 'DEMO' : status;
    // The update carries the old status, so a car allotted a moment ago is not freed.
    const done = await this.prisma.inventoryUnit.updateMany({ where: { vin, status: existing.status }, data: { ...data, status: next } });
    if (done.count === 0) throw new RowError(`Car ${vin} changed during the import. Import it again`);
    return 'updated';
  }

  /**
   * Understands the dealer's own columns (pricing.columns.ts). "Colours" may list
   * every colour of the variant. Extra columns named "Discount: X", "Charge: X"
   * or "Optional: X" become price lines too.
   */
  private async priceRow(_actor: AuthenticatedUser, r: RowReader, list: Upload): Promise<'added' | 'updated'> {
    const fuel = r.need('Fuel', ...FUEL);
    const found: PriceLine[] = PRICE_COLUMNS.flatMap(({ names, ...line }) => {
      const amount = r.amount(...names);
      return amount ? [{ ...line, amount }] : [];
    });
    for (const [header, value] of Object.entries(r.raw)) {
      const m = /^\s*(discount|charge|optional)\s*:\s*(.+?)\s*$/i.exec(header);
      if (!m || value === null || value === undefined || String(value).trim() === '') continue;
      const amount = Number(String(value).replace(/[₹,\s]/g, ''));
      if (!Number.isFinite(amount) || amount < 0) throw new RowError(`${header} is not a number`);
      const kind = m[1].toLowerCase();
      if (amount > 0) found.push({ code: `${kind}:${m[2]}`.toUpperCase(), label: m[2], kind: kind === 'discount' ? 'DISCOUNT' : 'CHARGE', amount, optional: kind !== 'charge' });
    }
    const lines = found.flatMap((l) => {
      if (!l.needs) return [l];
      const needs = l.needs.filter((n) => found.some((x) => x.code === n));
      if (needs.length > 0) return [{ ...l, needs }];
      // A bonus can stand alone where the main offer is zero. An add-on without its insurance cannot.
      return l.kind === 'DISCOUNT' ? [{ ...l, needs: undefined }] : [];
    });

    const exShowroom = r.number('Ex-showroom price', 'exshowroom', 'exshowroomprice', 'esp');
    if (exShowroom <= 0) throw new RowError('Ex-showroom price must be more than zero');
    const key = { model: modelName(r.need('Model', ...MODEL)), fuel, variant: r.need('Variant', ...VARIANT), modelYear: r.year() };
    const other = [...list.models].find((m) => m !== firstWord(key.model) && m === firstWord(key.variant));
    if (other) throw new RowError(`${key.variant} is written under ${key.model}. Correct the model`);
    const colours = colourList(r.text('colours', 'colors', 'colour', 'color'));
    const cap = (field: string, ...names: string[]) => (r.has(...names) ? { [field]: r.limit(...names) } : {});
    const data = {
      vehicleType: vehicleType(r, fuel), exShowroom, lines: lines as unknown as Prisma.InputJsonValue, active: true,
      ...(colours.length > 0 ? { colours } : {}),
      ...cap('salesCap', 'saleslimit', 'cacap'), ...cap('leaderCap', 'tllimit', 'tlcap'), ...cap('managerCap', 'managerlimit', 'adddisclim'),
    };
    const existing = await this.prisma.priceListItem.findFirst({
      where: { model: same(key.model), fuel: same(key.fuel), variant: same(key.variant), modelYear: key.modelYear },
    });
    const saved = existing ? await this.prisma.priceListItem.update({ where: { id: existing.id }, data }) : await this.prisma.priceListItem.create({ data: { ...key, ...data } });
    if (list.seen.has(saved.id)) list.note('written twice in the file. The last row was used', `${key.variant} ${key.modelYear}`);
    list.seen.add(saved.id);
    return existing ? 'updated' : 'added';
  }

  private async colourRow(_actor: AuthenticatedUser, r: RowReader, list: Upload): Promise<null> {
    const variant = r.need('Variant', ...VARIANT);
    const key = variantKey(variant);
    if (!list.colours.has(key) && !list.prices.some((p) => variantKey(p.variant) === key)) list.note('in the colour list but not in the price list', variant);
    list.colours.set(key, [...(list.colours.get(key) ?? []), ...colourList(r.need('Colour', 'colorname', 'colourname', 'colour', 'color', 'colours'))]);
    return null;
  }

  private async bankRow(_actor: AuthenticatedUser, r: RowReader, list: Upload): Promise<'updated' | null> {
    const name = r.need('Bank', 'hpn', 'bank', 'bankname');
    if (/^(n\/?a|none|not for loan use)$/i.test(name)) return null;
    list.banks.push(name);
    return 'updated';
  }

  private async coatingRow(_actor: AuthenticatedUser, r: RowReader, list: Upload): Promise<'updated'> {
    list.coatings.push(`${r.need('Coating', 'vas', 'coating', 'name')}: ${r.number('Price', 'amount', 'price')}`);
    return 'updated';
  }

  private async detailRow(_actor: AuthenticatedUser, r: RowReader, list: Upload): Promise<'updated' | null> {
    const label = r.need('Setting', 'setting');
    const key = SETTING_NAMES[label.toLowerCase()];
    if (!key) throw new RowError(`"${label}" is not a known setting`);
    const value = r.raw[Object.keys(r.raw).find((k) => k.trim().toLowerCase() === 'value') ?? ''];
    if (value === null || value === undefined || String(value).trim() === '') return null;
    list.details[key] = String(value).trim();
    return 'updated';
  }

  /** Work that needs the whole file: colours by variant, one setting from many rows, and what is no longer listed. */
  private async finishUpload(actor: AuthenticatedUser, kind: ImportKind, list: Upload, full: boolean, result: ImportResult): Promise<void> {
    if (kind === 'colours') {
      for (const [key, colours] of list.colours) {
        const items = list.prices.filter((p) => variantKey(p.variant) === key);
        await this.prisma.priceListItem.updateMany({ where: { id: { in: items.map((p) => p.id) } }, data: { colours: colourList(colours.join('/')) } });
        result.updated += items.length;
      }
      const bare = await this.prisma.priceListItem.findMany({ where: { active: true, colours: { isEmpty: true } }, select: { variant: true, modelYear: true } });
      for (const p of bare) list.note('without any colour. Only colours in stock can be quoted', `${p.variant} ${p.modelYear}`);
    }
    if (list.banks.length > 0) await this.settings.update(actor.id, { loanBanks: [...new Set(list.banks)].join('\n') });
    if (list.coatings.length > 0) await this.settings.update(actor.id, { coatings: list.coatings.join('\n') });
    if (Object.keys(list.details).length > 0) await this.settings.update(actor.id, list.details);
    if (!full || list.seen.size === 0) return;
    if (result.errors.length > 0) {
      if (kind === 'prices' || kind === 'stock') result.notes.push('Older rows were kept, because some rows of this file have problems. Correct them and upload again.');
      return;
    }
    if (kind === 'prices') {
      const gone = await this.prisma.priceListItem.updateMany({ where: { active: true, id: { notIn: [...list.seen] } }, data: { active: false } });
      if (gone.count > 0) result.notes.push(`${gone.count} older cars are not in this file and can no longer be quoted.`);
    }
    if (kind === 'stock') {
      const gone = await this.prisma.inventoryUnit.updateMany({ where: { status: { in: ['AVAILABLE', 'TRANSIT'] }, vin: { notIn: [...list.seen] } }, data: { status: 'BLOCKED' } });
      if (gone.count > 0) result.notes.push(`${gone.count} cars are not in this file and are now blocked in Stock.`);
    }
  }

  private async accessoryRow(_actor: AuthenticatedUser, r: RowReader): Promise<'added' | 'updated'> {
    const name = r.need('Accessory name', 'name', 'accessory', 'accessoryname', 'item');
    const model = modelName(r.text(...MODEL) || 'ALL');
    const price = r.number('Price', 'price', 'amount', 'mrp');
    const existing = await this.prisma.accessory.findFirst({ where: { name: same(name), model: same(model) } });
    if (existing) await this.prisma.accessory.update({ where: { id: existing.id }, data: { price, active: true } });
    else await this.prisma.accessory.create({ data: { name, model, price } });
    return existing ? 'updated' : 'added';
  }

  private async staffRow(actor: AuthenticatedUser, r: RowReader): Promise<'added' | 'updated'> {
    const salesTeamId = r.need('Login ID', 'loginid', 'userid', 'salesteamid', 'id').toUpperCase();
    if (!/^[A-Z0-9_]{3,64}$/.test(salesTeamId)) throw new RowError('Login ID can have only letters, digits and _');
    const role = r.need('Role', 'role').toUpperCase().replace(/[\s-]/g, '_') as UserRole;
    if (!(role in UserRole)) throw new RowError(`Role must be one of: ${Object.keys(UserRole).join(', ')}`);
    if (role === 'OWNER' && actor.role !== 'OWNER') throw new RowError('Only the owner can add an owner');
    const seniorId = r.text('reportsto', 'teamleader', 'teamleaderid', 'tl').toUpperCase();
    const place = seniorId ? placeUnder(role, await this.prisma.user.findUnique({ where: { salesTeamId: seniorId } })) : {};
    if (!place) throw new RowError(`${seniorId} is not a senior for this job. Put GM first, then sales managers, team leaders and salespeople`);
    const type = r.text('vehicletype').toUpperCase();
    const cap = r.text('discountlimit', 'discountcap');
    const data = {
      name: r.need('Name', 'name'),
      role,
      vehicleType: (type === 'EV' ? 'EV' : type === 'PV' || type === 'ICE' ? 'PV' : 'ALL') as VehicleType,
      ...place,
      ...(cap ? { discountCap: r.number('Discount limit', 'discountlimit', 'discountcap') } : {}),
    };
    const existing = await this.prisma.user.findUnique({ where: { salesTeamId } });
    if (existing) {
      if (existing.role === 'OWNER' && actor.role !== 'OWNER') throw new RowError('Only the owner can change an owner');
      if (existing.role !== role) {
        const team = await this.prisma.user.count({ where: { status: 'ACTIVE', OR: [{ teamLeaderId: existing.id }, { managerId: existing.id }] } });
        if (team > 0) throw new RowError(`${team} people report to ${existing.name}. Put them under someone else first`);
      }
      const clear = existing.role !== role && !seniorId ? { teamLeaderId: null, managerId: null } : {};
      await this.prisma.user.update({ where: { id: existing.id }, data: { ...data, ...clear } });
      return 'updated';
    }
    const password = r.need('Password', 'password');
    if (password.length < 8) throw new RowError('Password must have at least 8 characters');
    await this.prisma.user.create({ data: { salesTeamId, passwordHash: await this.passwords.hash(password), branchId: actor.branchId, ...data } });
    return 'added';
  }

  private async leadRow(actor: AuthenticatedUser, r: RowReader): Promise<'added' | 'updated'> {
    const loginId = r.text('salesperson', 'salespersonid', 'assignedto').toUpperCase();
    const sales = loginId ? await this.prisma.user.findUnique({ where: { salesTeamId: loginId } }) : null;
    if (loginId && !sales) throw new RowError(`Salesperson ${loginId} not found`);
    await this.leads.create(actor, {
      name: r.need('Name', 'name', 'customername'),
      mobile: r.need('Mobile', 'mobile', 'mobileno', 'phone', 'mobilenumber').replace(/\D/g, '').slice(-10),
      model: r.need('Model', 'model', 'modelname'),
      fuel: r.need('Fuel', 'fuel', 'fueltype'),
      source: r.text('source') || 'Uploaded list',
      address: r.text('address', 'area', 'city') || undefined,
      assignedToId: sales?.id,
      consent: false,
    });
    return 'added';
  }
}
