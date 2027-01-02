import { JOBS, LOGIN_ID, LOGIN_ID_RULE, loginIdOf, passwordProblem } from '../common/logins';
import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, UserRole, type UnitStatus, type VehicleType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PasswordService } from '../auth/password.service';
import { lineOf, placeUnder } from '../common/reporting';
import type { AuthenticatedUser } from '../common/types';
import { carModel, coatingLines, colourName, fuelFrom, fuelName, modelName, PRICE_COLUMNS, RTO_SCRAP, variantKey, variantName } from './pricing.columns';
import type { PriceLine } from './pricing.engine';
import { BookingsService, listOf } from './bookings.service';
import { LeadsService } from './leads.service';
import { SETTING_NAMES, SettingsService } from './settings.service';
import { running, SchemesService } from './schemes.service';
import { WorkService } from './work.service';

export const IMPORT_KINDS = ['prices', 'colours', 'accessories', 'coatings', 'banks', 'details', 'stock', 'staff', 'newstaff', 'logins', 'leads'] as const;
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
const VARIANT = ['variant', 'varient', 'productline', 'pl'];
const firstWord = (s: string): string => s.trim().toLowerCase().split(/\s+/)[0];
const byCar = (model: string, fuel: string, variant: string): string => `${carModel(model, fuel)}|${fuel}|${variantKey(variant)}`.toLowerCase();
/** Road tax is a quarter less with a scrap certificate, on every car of the dealer's list. */
const SCRAP_SHARE = 0.75;
/** What the dealer's own stock sheet says about a promise: a customer, a salesperson or a remark. */
const heldBy = (r: RowReader): string | null => {
  const [customer, by, remark] = [r.text('customername'), r.text('caname'), r.text('dateofbooking', 'heldfor')].map((t) => (/[a-z0-9]/i.test(t) ? t.replace(/^(\d{4}-\d\d-\d\d).*/, '$1') : ''));
  return [customer, by ? `by ${by}` : '', remark].filter(Boolean).join(', ').slice(0, 200) || null;
};
const colourList = (s: string): string[] => [...new Map(s.split(/[,;|/]/).map((c) => c.trim()).filter(Boolean).map(colourName).map((c) => [c.toLowerCase(), c])).values()];

/** What one upload remembers from row to row. */
class Upload {
  readonly seen = new Set<string>();
  readonly models = new Set<string>();
  readonly colours = new Map<string, string[]>();
  readonly banks: string[] = [];
  readonly coatings: string[] = [];
  readonly details: Record<string, string> = {};
  /** True when the file has cars for sale, not only demo cars. */
  forSale = false;
  prices: Array<{ id: string; model: string; fuel: string; variant: string; modelYear: number; lines?: Prisma.JsonValue; colours?: string[] }> = [];
  private readonly byNote = new Map<string, string[]>();
  /** Replace: the file is the whole list. Otherwise it only adds and changes, and an empty cell keeps what the app has. */
  constructor(readonly replace: boolean) {}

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
  /** A password exactly as written, without spaces around it. */
  password(...names: string[]): string {
    const given = names.map((n) => this.byKey.get(n)).find((v) => v !== null && v !== undefined && String(v).trim() !== '');
    const password = String(given ?? '').trim();
    const problem = password && passwordProblem(password);
    if (problem) throw new RowError(problem);
    return password;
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
    // "MFG 2026", or only the date the car was made.
    const names = ['year', 'modelyear', 'mfgyear', 'my', 'manufacturingyr', 'manufacturingyear', 'mfgyr', 'manufacturingdate'];
    const y = Number(/(?<!\d)20\d\d(?!\d)/.exec(this.need('Year', ...names))?.[0]);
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
    private readonly schemes: SchemesService,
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
    return [...running(item.lines as unknown as PriceLine[]), ...coatingLines((await this.settings.get()).coatings)];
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

  /** Customer names in the dealer's sheet are for the seniors; a salesperson sees that the car is held. */
  async stock(role: UserRole) {
    const senior = ['OWNER', 'GM', 'EV_MANAGER', 'PV_MANAGER', 'TL'].includes(role);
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
    return { units: units.map((u) => (senior ? u : { ...u, heldFor: u.heldFor ? 'a customer' : null, oldStockSupport: null })), waiting };
  }

  async setUnitStatus(actor: AuthenticatedUser, id: string, status: 'AVAILABLE' | 'DEMO' | 'TRANSIT' | 'BLOCKED', reason: string) {
    return this.work.run(actor, async (w) => {
      await this.bookings.lockQueue(w.tx);
      const changed = await w.tx.inventoryUnit.updateMany({
        where: { id, status: { in: ['AVAILABLE', 'DEMO', 'TRANSIT', 'BLOCKED'] } },
        data: { status, ...(status === 'BLOCKED' ? {} : { heldFor: null }) },
      });
      if (changed.count === 0) throw new BadRequestException('This car is allotted or delivered. Cancel or change the booking first.');
      await w.record('stock.status', 'inventory_unit', id, { status }, reason);
      await this.bookings.allotWaiting(w);
      await this.leads.releaseWaitingDrives(w);
      return { id, status };
    });
  }

  private readonly unsold = { status: { in: ['AVAILABLE', 'TRANSIT', 'BLOCKED'] as UnitStatus[] }, booking: null };

  /** What still has to be filled in, so that quotations and approvals work for every car. */
  async missing(): Promise<Array<{ what: string; list: string; items: string[] }>> {
    const [prices, units, staff, settings] = await Promise.all([
      this.prisma.priceListItem.findMany({ where: { active: true }, orderBy: [{ model: 'asc' }, { exShowroom: 'asc' }] }),
      this.prisma.inventoryUnit.findMany({ where: { status: { in: ['AVAILABLE', 'TRANSIT', 'BLOCKED'] } }, select: { model: true, fuel: true, variant: true, modelYear: true, vin: true } }),
      this.prisma.user.findMany({ where: { status: 'ACTIVE' }, select: { name: true, role: true, teamLeaderId: true, managerId: true }, orderBy: { name: 'asc' } }),
      this.settings.get(),
    ]);
    const carKey = (c: { model: string; fuel: string; variant: string; modelYear: number }) => `${byCar(c.model, c.fuel, c.variant)}|${c.modelYear}`;
    const inStock = new Set(units.map(carKey));
    const priced = new Set(prices.map(carKey));
    const without = (test: (codes: string[], p: (typeof prices)[number]) => boolean) => prices.filter((p) => test((p.lines as unknown as PriceLine[]).map((l) => l.code), p)).map((p) => `${p.variant} ${p.modelYear}`);
    const jobs: Array<[string, UserRole[]]> = [
      ['General Manager', ['GM']], ['Sales manager, petrol, diesel and CNG', ['PV_MANAGER']], ['Sales manager, electric', ['EV_MANAGER']], ['Reception', ['RECEPTION']], ['Test drive coordinator', ['TD_COORDINATOR']], ['Accounts', ['ACCOUNTS_MANAGER']],
      ['Cashier', ['CASHIER_MANAGER']], ['Finance', ['FINANCE_MANAGER']], ['Accessories', ['ACCESSORIES_MANAGER']], ['PDI', ['PDI_MANAGER']], ['Insurance', ['INSURANCE_EXEC']], ['RTO', ['RTO_EXEC']], ['Customer care', ['CRM_EXEC']],
    ];
    const details: Array<[string, string]> = [['Address', settings.companyAddress], ['Phone', settings.companyPhone], ['Email', settings.companyEmail], ['GST number', settings.companyGstin], ['PAN', settings.companyPan], ['Bank details', settings.bankDetails]];
    return [
      { what: 'In stock without a price, so they cannot be quoted', list: 'Price list', items: units.filter((u) => !priced.has(carKey(u))).map((u) => `${u.variant} ${u.modelYear}, ${u.vin}`) },
      { what: 'Without registration charges', list: 'Price list', items: without((codes, p) => p.vehicleType !== 'EV' && !codes.includes('RTO:NORMAL')) },
      { what: 'Without insurance', list: 'Price list', items: without((codes) => !codes.includes('INSURANCE')) },
      { what: 'Without any scheme', list: 'the scheme letter, or Price list', items: without((codes) => !codes.some((c) => c.startsWith('DISCOUNT:'))) },
      { what: 'Without discount limits, so only people with a limit in Staff may give extra discount without approval', list: 'Price list', items: without((_, p) => p.salesCap === null && p.leaderCap === null && p.managerCap === null) },
      { what: 'Without any colour', list: 'Price list, sheet Colours', items: without((_, p) => p.colours.length === 0 && !inStock.has(carKey(p))) },
      { what: 'Jobs with nobody', list: 'Staff', items: jobs.filter(([, roles]) => !staff.some((s) => roles.includes(s.role))).map(([job]) => job) },
      { what: 'Team leaders and salespeople without a senior', list: 'Staff', items: staff.filter((s) => (s.role === 'TL' && !s.managerId) || (s.role === 'SALES' && !s.teamLeaderId && !s.managerId)).map((s) => s.name) },
      { what: 'Dealer details not filled in', list: 'Dealer details', items: details.filter(([, value]) => !value.trim()).map(([label]) => label) },
    ].filter((m) => m.items.length > 0);
  }

  async import(actor: AuthenticatedUser, kind: ImportKind, rows: Row[], full = false): Promise<ImportResult> {
    const result: ImportResult = { added: 0, updated: 0, errors: [], notes: [] };
    const run: (this: CatalogService, a: AuthenticatedUser, r: RowReader, l: Upload) => Promise<'added' | 'updated' | null> = {
      prices: this.priceRow, colours: this.colourRow, accessories: this.accessoryRow, coatings: this.coatingRow, banks: this.bankRow, details: this.detailRow,
      stock: this.stockRow, staff: this.staffRow, newstaff: this.newStaffRow, logins: this.loginRow, leads: this.leadRow,
    }[kind];
    const list = new Upload(full);
    if (kind === 'prices') for (const raw of rows) list.models.add(firstWord(new RowReader(raw).text(...MODEL)));
    if (kind === 'stock' || kind === 'colours') list.prices = await this.prisma.priceListItem.findMany({ where: { active: true }, select: { id: true, model: true, fuel: true, variant: true, modelYear: true, colours: true } });
    if (kind === 'prices') list.prices = await this.prisma.priceListItem.findMany({ select: { id: true, model: true, fuel: true, variant: true, modelYear: true, lines: true, colours: true } });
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
    await this.finishUpload(actor, kind, list, result);
    result.notes.push(...list.notes());
    if (kind === 'prices' && list.seen.size > 0) result.notes.push(...(await this.work.run(actor, (w) => this.schemes.again(w.tx))));
    await this.work.run(actor, async (w) => {
      await w.record('import.done', 'import', kind, { added: result.added, updated: result.updated, errors: result.errors.length });
      if (kind === 'stock') {
        await this.bookings.allotWaiting(w);
        await this.leads.releaseWaitingDrives(w);
      }
    });
    return result;
  }

  private async stockRow(_actor: AuthenticatedUser, r: RowReader, list: Upload): Promise<'added' | 'updated' | null> {
    // Billed but not delivered: no longer the showroom's to sell.
    if (['mfgyr', 'tminvoicedate', 'physicalstatus', 'status'].some((n) => /^bbnd$/i.test(r.text(n)))) {
      list.note('billed but not delivered (BBND), not taken into stock', r.text(...VARIANT));
      return null;
    }
    const vin = r.need('Chassis number', 'vin', 'chassisno', 'chassisnumber', 'chassis', 'vinno', 'chasisno').toUpperCase().replace(/\s/g, '');
    if (!/^[A-Z0-9]{6,20}$/.test(vin)) throw new RowError('Chassis number is not valid');
    const variant = r.need('Variant', ...VARIANT);
    const engine = r.text('engineno', 'enginenumber').toUpperCase();
    const wrote = r.text('parentproductline', ...MODEL) || variant;
    const known = r.text(...FUEL) ? fuelName(r.text(...FUEL)) : list.prices.find((p) => variantKey(p.variant) === variantKey(variant) && firstWord(p.model) === firstWord(wrote))?.fuel;
    const fuel = known ?? fuelFrom(variant, engine);
    if (!fuel) throw new RowError('Fuel is missing, and the variant is not in the price list');
    const given = r.text('status', 'stockstatus').toUpperCase().replace(/[\s-]/g, '_');
    const map: Record<string, 'AVAILABLE' | 'DEMO' | 'TRANSIT' | 'BLOCKED'> = {
      '': 'AVAILABLE', AVAILABLE: 'AVAILABLE', FREE: 'AVAILABLE', IN_YARD: 'AVAILABLE', DEMO: 'DEMO', TRANSIT: 'TRANSIT', IN_TRANSIT: 'TRANSIT', BLOCKED: 'BLOCKED',
      // Allotted to a customer in Tata's own system, so nobody here may promise it.
      ALLOCATED: 'BLOCKED', ALLOTTED: 'BLOCKED',
    };
    if (!map[given]) throw new RowError('Status must be Available, Demo, Transit or Blocked');
    const onTheWay = /transit/i.test(r.text('physicalstatus'));
    const tellsHeld = r.has('customername', 'caname', 'heldfor');
    const heldFor = heldBy(r);
    const status = map[given] !== 'AVAILABLE' ? map[given] : heldFor ? 'BLOCKED' : onTheWay ? 'TRANSIT' : 'AVAILABLE';
    const modelYear = r.year();
    const written = { model: carModel(wrote, fuel), variant };
    const fuelOfEngine = fuelFrom('', engine);
    if (/^(Diesel|Petrol)$/.test(fuel) && fuelOfEngine && fuelOfEngine !== fuel) list.note(`with an engine number of another fuel. Check the sheet`, `${vin} ${variant}`);
    // The stock sheet says Nexon EV 3.0 where the price list says Nexon. The price list's name is used.
    const alike = list.prices.filter((p) => p.fuel.toLowerCase() === fuel.toLowerCase() && variantKey(p.variant) === variantKey(written.variant) && firstWord(p.model) === firstWord(written.model));
    const price = alike.find((p) => p.modelYear === modelYear && p.model.toLowerCase() === written.model.toLowerCase()) ?? alike.find((p) => p.modelYear === modelYear) ?? alike[0];
    // A test drive car that is no longer sold would only add an old model to the dropdowns.
    if (status === 'DEMO' && r.has('demodiscount') && !list.prices.some((p) => p.model === (price?.model ?? written.model) && p.fuel === (price?.fuel ?? fuel))) {
      list.note('demo cars of models no longer sold, not taken', variant);
      return null;
    }
    if (status !== 'DEMO' && price?.modelYear !== modelYear) list.note('in stock but not in the price list, so they cannot be quoted', `${written.variant} ${modelYear}`);
    list.seen.add(vin);
    if (status !== 'DEMO') list.forSale = true;
    const [location, keyNumber, ras] = [r.text('location', 'yard'), r.text('keynumber', 'keyno'), r.text('ras')];
    const filledIn = (value: string) => value !== '' || list.replace;
    const data = {
      vehicleType: vehicleType(r, fuel),
      model: price?.model ?? written.model,
      fuel: price?.fuel ?? fuel,
      variant: price?.variant ?? written.variant,
      colour: colourName(r.need('Colour', 'colour', 'color', 'vccolor', 'colourname', 'colorname')),
      modelYear,
      stockDate: r.date('Stock date', 'stockdate', 'stockentrydate', 'date', 'receiveddate', 'tminvoicedate'),
      ...(filledIn(location) ? { location: location || null } : {}),
      ...(filledIn(keyNumber) ? { keyNumber: keyNumber || null } : {}),
      ...(engine ? { engineNo: engine } : {}),
      ...(tellsHeld ? { heldFor } : {}),
      ...(r.has('ras') && filledIn(ras) ? { oldStockSupport: r.amount('ras') || null } : {}),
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
    const saysStatus = given !== '' || tellsHeld || r.has('physicalstatus');
    const next = !saysStatus ? existing.status : !tellsHeld && existing.heldFor && status !== 'DEMO' ? 'BLOCKED' : existing.status === 'DEMO' && r.has('physicalstatus') && status !== 'BLOCKED' && !heldFor ? 'DEMO' : status;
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
    const fuel = fuelName(r.need('Fuel', ...FUEL));
    const inFile: PriceLine[] = PRICE_COLUMNS.flatMap(({ names, ...line }) => {
      const amount = r.amount(...names);
      return amount ? [{ ...line, amount }] : [];
    });
    for (const [header, value] of Object.entries(r.raw)) {
      const m = /^\s*(discount|charge|optional)\s*:\s*(.+?)\s*$/i.exec(header);
      if (!m || value === null || value === undefined || String(value).trim() === '') continue;
      const amount = Number(String(value).replace(/[₹,\s]/g, ''));
      if (!Number.isFinite(amount) || amount < 0) throw new RowError(`${header} is not a number`);
      const kind = m[1].toLowerCase();
      if (amount > 0) inFile.push({ code: `${kind}:${m[2]}`.toUpperCase(), label: m[2], kind: kind === 'discount' ? 'DISCOUNT' : 'CHARGE', amount, optional: kind !== 'charge' });
    }
    const exShowroom = r.number('Ex-showroom price', 'exshowroom', 'exshowroomprice', 'esp');
    if (exShowroom <= 0) throw new RowError('Ex-showroom price must be more than zero');
    const variant = variantName(r.need('Variant', ...VARIANT));
    const wrote = r.text(...MODEL) || variant.split(/[\s\d]/)[0];
    const key = { model: carModel(wrote, fuel), fuel, variant, modelYear: r.year() };
    const alike = list.prices.filter((p) => byCar(p.model, fuelName(p.fuel), p.variant) === byCar(key.model, fuel, variant));
    const existing = alike.find((p) => p.modelYear === key.modelYear);
    const found = this.withKeptLines(r, inFile, existing, alike[0], list, key);

    const lines = found.flatMap((l) => {
      if (!l.needs) return [l];
      const needs = l.needs.filter((n) => found.some((x) => x.code === n));
      if (needs.length > 0) return [{ ...l, needs }];
      // A bonus can stand alone where the main offer is zero. An add-on without its insurance cannot.
      return l.kind === 'DISCOUNT' ? [{ ...l, needs: undefined }] : [];
    });

    const other = [...list.models].find((m) => m !== firstWord(key.model) && m === firstWord(key.variant));
    if (other) throw new RowError(`${key.variant} is written under ${key.model}. Correct the model`);
    const written = colourList(r.text('colours', 'colors', 'colour', 'color'));
    const colours = written.length > 0 && existing && !list.replace ? colourList([...(existing.colours ?? []), ...written].join('/')) : written;
    const cap = (field: string, ...names: string[]) => (r.text(...names) || (list.replace && r.has(...names)) ? { [field]: r.limit(...names) } : {});
    const data = {
      vehicleType: vehicleType(r, fuel), exShowroom, lines: lines as unknown as Prisma.InputJsonValue, active: true,
      ...(colours.length > 0 ? { colours } : {}),
      ...cap('salesCap', 'saleslimit', 'cacap'), ...cap('leaderCap', 'tllimit', 'tlcap'), ...cap('managerCap', 'managerlimit', 'adddisclim'),
    };
    const saved = existing ? await this.prisma.priceListItem.update({ where: { id: existing.id }, data: { ...data, model: key.model, fuel, variant: variantName(existing.variant) } }) : await this.prisma.priceListItem.create({ data: { ...key, ...data } });
    if (existing) Object.assign(existing, { lines: saved.lines, colours: saved.colours });
    else list.prices.push(saved);
    if (list.seen.has(saved.id)) list.note('written twice in the file. The last row was used', `${key.variant} ${key.modelYear}`);
    list.seen.add(saved.id);
    return existing ? 'updated' : 'added';
  }

  /**
   * The showroom's monthly price sheet has only some of the columns. What it does not have
   * is kept from before, so that a price change does not remove the schemes.
   */
  private withKeptLines(r: RowReader, inFile: PriceLine[], old: Upload['prices'][number] | undefined, otherYear: Upload['prices'][number] | undefined, list: Upload, key: { model: string; variant: string }): PriceLine[] {
    const missing = PRICE_COLUMNS.filter((c) => !r.has(...c.names));
    const linesOf = (p: Upload['prices'][number]) => p.lines as unknown as PriceLine[];
    const found = [...inFile];
    const add = (from: PriceLine[]) => { for (const l of from) if (!found.some((x) => x.code === l.code)) found.push(l); };
    const at = (lines: PriceLine[], code: string) => lines.find((l) => l.code === code)?.amount ?? 0;

    const dropped = missing.filter((c) => c.code !== RTO_SCRAP).map((c) => c.code);
    // The monthly price tab has no scheme columns at all.
    const monthly = missing.length < PRICE_COLUMNS.length - 1 && PRICE_COLUMNS.every((c) => c.kind !== 'DISCOUNT' || missing.includes(c));
    if (monthly) {
      const bh = found.findIndex((l) => l.code === 'RTO:BH');
      if (bh >= 0 && found[bh].amount === at(found, 'INSURANCE')) {
        found.splice(bh, 1);
        list.note('with the insurance amount written as BH registration, so BH registration is not offered', key.variant);
      }
      if (old) add(linesOf(old).filter((l) => dropped.includes(l.code) || !PRICE_COLUMNS.some((c) => c.code === l.code)));
      else {
        // A new variant: a charge that is the same on every other car of this model and fuel is the same here.
        const others = list.prices.filter((p) => p.model === key.model && fuelName(p.fuel) === fuelName(r.text(...FUEL)) && linesOf(p).length > 0).map(linesOf);
        const shared = (others[0] ?? []).filter((l) => l.kind === 'CHARGE' && dropped.includes(l.code) && others.every((o) => at(o, l.code) === l.amount));
        add([...(otherYear ? linesOf(otherYear).filter((l) => l.kind === 'CHARGE' && dropped.includes(l.code)) : []), ...shared]);
        list.note('new. They have no schemes and no discount limits yet', key.variant);
      }
      const rto = at(inFile, 'RTO:NORMAL');
      if (missing.some((c) => c.code === RTO_SCRAP) && rto && fuelName(r.text(...FUEL)) !== 'Electric') {
        const { code, label, kind, optional, group } = PRICE_COLUMNS.find((c) => c.code === RTO_SCRAP)!;
        add([{ code, label, kind, optional, group, amount: Math.round(rto * SCRAP_SHARE) }]);
      }
    }
    if (old && !list.replace) {
      // An empty cell keeps the amount in the app. Zero takes it away.
      const filled = new Set(PRICE_COLUMNS.filter((c) => r.text(...c.names) !== '').map((c) => c.code));
      for (const [header, value] of Object.entries(r.raw)) if (String(value ?? '').trim() !== '') filled.add(header.trim().replace(/\s*:\s*/, ':').toUpperCase());
      add(linesOf(old).filter((l) => !filled.has(l.code) && !(monthly && l.code === RTO_SCRAP)));
    }
    // The order of the columns is the order on the printed quotation.
    const place = (l: PriceLine) => { const i = PRICE_COLUMNS.findIndex((c) => c.code === l.code); return i < 0 ? PRICE_COLUMNS.length : i; };
    return found.sort((a, b) => place(a) - place(b));
  }

  private async colourRow(_actor: AuthenticatedUser, r: RowReader, list: Upload): Promise<null> {
    const variant = r.need('Variant', ...VARIANT);
    const model = r.text(...MODEL);
    const fuel = r.text(...FUEL);
    // Model and fuel keep "Pure" of one car from taking the colours of another.
    const key = model ? `${firstWord(model)}|${fuel ? fuelName(fuel).toLowerCase() : ''}|${variantKey(variant)}` : variantKey(variant);
    const known = list.prices.some((p) => this.colourFits(p, key));
    if (!list.colours.has(key) && !known) list.note('in the colour list but not in the price list', variant);
    list.colours.set(key, [...(list.colours.get(key) ?? []), ...colourList(r.need('Colour', 'colorname', 'colourname', 'colour', 'color', 'colours'))]);
    return null;
  }

  private colourFits(price: { model: string; fuel: string; variant: string }, key: string): boolean {
    if (!key.includes('|')) return variantKey(price.variant) === key;
    const [model, fuel, variant] = key.split('|');
    return firstWord(price.model) === model && (!fuel || price.fuel.toLowerCase() === fuel) && variantKey(price.variant) === variant;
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
  private async finishUpload(actor: AuthenticatedUser, kind: ImportKind, list: Upload, result: ImportResult): Promise<void> {
    if (kind === 'colours') {
      for (const [key, colours] of list.colours) {
        const items = list.prices.filter((p) => this.colourFits(p, key));
        for (const p of items) await this.prisma.priceListItem.update({ where: { id: p.id }, data: { colours: colourList([...(list.replace ? [] : (p.colours ?? [])), ...colours].join('/')) } });
        result.updated += items.length;
      }
      const bare = await this.prisma.priceListItem.findMany({ where: { active: true, colours: { isEmpty: true } }, select: { variant: true, modelYear: true } });
      for (const p of bare) list.note('without any colour. Only colours in stock can be quoted', `${p.variant} ${p.modelYear}`);
    }
    const replace = list.replace && result.errors.length === 0;
    const merged = (now: string, rows: string[], nameOf: (row: string) => string) =>
      [...new Map([...(replace ? [] : now.split('\n')), ...rows].filter((row) => row.trim()).map((row) => [nameOf(row).trim().toLowerCase(), row.trim()])).values()].join('\n');
    if (list.banks.length > 0) await this.settings.update(actor.id, { loanBanks: merged((await this.settings.get()).loanBanks, list.banks, (row) => row) });
    if (list.coatings.length > 0) await this.settings.update(actor.id, { coatings: merged((await this.settings.get()).coatings, list.coatings, (row) => row.split(/[:=]/)[0]) });
    if (Object.keys(list.details).length > 0) await this.settings.update(actor.id, list.details);
    if (list.seen.size === 0) return;
    if (!list.replace) {
      const older = kind === 'prices' ? await this.prisma.priceListItem.count({ where: { active: true, id: { notIn: [...list.seen] } } })
        : kind === 'stock' && list.forSale ? await this.prisma.inventoryUnit.count({ where: { ...this.unsold, vin: { notIn: [...list.seen] } } }) : 0;
      if (older > 0) result.notes.push(kind === 'prices' ? `${older} other cars in the price list are not in this file. They were kept.` : `${older} other cars in stock are not in this file. They were kept. If they are sold elsewhere, upload the full stock and choose Replace.`);
      return;
    }
    if (result.errors.length > 0) {
      result.notes.push('Nothing was removed, because some rows of this file have problems. Correct them and upload again.');
      return;
    }
    if (kind === 'accessories') {
      const gone = await this.prisma.accessory.updateMany({ where: { active: true, id: { notIn: [...list.seen] } }, data: { active: false } });
      if (gone.count > 0) result.notes.push(`${gone.count} older accessories are not in this file and are no longer offered.`);
    }
    if (kind === 'prices') {
      const gone = await this.prisma.priceListItem.updateMany({ where: { active: true, id: { notIn: [...list.seen] } }, data: { active: false } });
      if (gone.count > 0) result.notes.push(`${gone.count} older cars are not in this file and can no longer be quoted.`);
    }
    if (kind === 'stock' && list.forSale) {
      const free = { ...this.unsold, vin: { notIn: [...list.seen] } };
      const gone = await this.prisma.inventoryUnit.deleteMany({ where: { ...free, testDrives: { none: {} } } });
      const kept = await this.prisma.inventoryUnit.updateMany({ where: { ...free, status: { in: ['AVAILABLE', 'TRANSIT'] } }, data: { status: 'BLOCKED' } });
      if (gone.count + kept.count > 0) result.notes.push(`${gone.count + kept.count} cars are not in this file and are no longer in stock.`);
    }
  }

  private async accessoryRow(_actor: AuthenticatedUser, r: RowReader, list: Upload): Promise<'added' | 'updated'> {
    const name = r.need('Accessory name', 'name', 'accessory', 'accessoryname', 'item');
    const model = modelName(r.text(...MODEL) || 'ALL');
    const price = r.number('Price', 'price', 'amount', 'mrp');
    const existing = await this.prisma.accessory.findFirst({ where: { name: same(name), model: same(model) } });
    const saved = existing ? await this.prisma.accessory.update({ where: { id: existing.id }, data: { price, active: true } }) : await this.prisma.accessory.create({ data: { name, model, price } });
    list.seen.add(saved.id);
    return existing ? 'updated' : 'added';
  }

  /** The sheet for new people only: a Login ID in use belongs to somebody else. */
  private async newStaffRow(actor: AuthenticatedUser, r: RowReader, list: Upload): Promise<'added' | 'updated'> {
    await this.freeLoginId(loginIdOf(r.need('New Login ID', 'newloginid')));
    return this.staffRow(actor, r, list);
  }

  private async freeLoginId(salesTeamId: string): Promise<void> {
    if (!LOGIN_ID.test(salesTeamId)) throw new RowError(LOGIN_ID_RULE);
    const taken = await this.prisma.user.findUnique({ where: { salesTeamId }, select: { name: true } });
    if (taken) throw new RowError(`Login ID ${salesTeamId} already belongs to ${taken.name}. Choose another`);
  }

  /** Login IDs and passwords for people already in the app. Nothing else of theirs is changed. */
  private async loginRow(actor: AuthenticatedUser, r: RowReader): Promise<'updated' | null> {
    const wanted = loginIdOf(r.text('newloginid'));
    const password = r.password('newpassword');
    if (!wanted && !password) return null;
    const now = loginIdOf(r.need('Current Login ID', 'currentloginid'));
    const person = await this.prisma.user.findUnique({ where: { salesTeamId: now } });
    if (!person) throw new RowError(`Nobody has the Login ID ${now} now. Download the file again`);
    if (person.role === 'OWNER' && actor.role !== 'OWNER') throw new RowError('Only the owner can change an owner');
    if (password && person.id === actor.id) throw new RowError('Change your own password by pressing your name in the app');
    if (wanted && wanted !== now) await this.freeLoginId(wanted);
    await this.prisma.user.update({ where: { id: person.id }, data: { ...(wanted ? { salesTeamId: wanted } : {}), ...(password ? await this.givenPassword(password) : {}) } });
    if (password) await this.signOut(person.id);
    return 'updated';
  }

  private async givenPassword(password: string) {
    return { passwordHash: await this.passwords.hash(password), mustChangePassword: true };
  }
  private async signOut(userId: string): Promise<void> {
    await this.prisma.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  private async staffRow(actor: AuthenticatedUser, r: RowReader, list: Upload): Promise<'added' | 'updated'> {
    const salesTeamId = loginIdOf(r.need('Login ID', 'loginid', 'newloginid', 'userid', 'salesteamid', 'id'));
    if (!LOGIN_ID.test(salesTeamId)) throw new RowError(LOGIN_ID_RULE);
    const job = r.need('Job', 'role', 'job');
    const role = (Object.keys(JOBS) as UserRole[]).find((k) => [k, JOBS[k]].some((n) => n.toLowerCase().replace(/[^a-z]/g, '') === job.toLowerCase().replace(/[^a-z]/g, '')));
    if (!role) throw new RowError(`Job must be one of: ${Object.values(JOBS).join(', ')}`);
    if (role === 'OWNER' && actor.role !== 'OWNER') throw new RowError('Only the owner can add an owner');
    // The list for new people shows the name after the Login ID.
    const seniorId = loginIdOf(r.text('reportsto', 'teamleader', 'teamleaderid', 'tl').split(' - ')[0]);
    const place = seniorId ? placeUnder(role, await this.prisma.user.findUnique({ where: { salesTeamId: seniorId } })) : {};
    if (!place) throw new RowError(`${seniorId} is not a senior for this job. Put GM first, then sales managers, team leaders and salespeople`);
    const existing = await this.prisma.user.findUnique({ where: { salesTeamId } });
    const type = r.text('vehicletype', 'sells').toUpperCase();
    const cap = r.text('discountlimit', 'discountcap');
    const data = {
      name: r.need('Name', 'name'),
      role,
      ...(type || !existing ? { vehicleType: (type === 'EV' ? 'EV' : type === 'PV' || type === 'ICE' ? 'PV' : 'ALL') as VehicleType } : {}),
      ...place,
      // 0 does not take away a limit set in the Staff screen since the file was made.
      ...(cap && (!existing || r.number('Discount limit', 'discountlimit', 'discountcap') > 0) ? { discountCap: r.number('Discount limit', 'discountlimit', 'discountcap') } : {}),
    };
    if (existing) {
      if (existing.role === 'OWNER' && actor.role !== 'OWNER') throw new RowError('Only the owner can change an owner');
      if (existing.role !== role) {
        const team = await this.prisma.user.count({ where: { status: 'ACTIVE', OR: [{ teamLeaderId: existing.id }, { managerId: existing.id }] } });
        if (team > 0) throw new RowError(`${team} people report to ${existing.name}. Put them under someone else first`);
      }
      const clear = existing.role !== role && !seniorId ? { teamLeaderId: null, managerId: null } : {};
      // An old file still has the first passwords; they must not undo the ones people chose themselves.
      const own = existing.lastLoginAt !== null && !existing.mustChangePassword;
      const password = r.password('password');
      if (password && own) list.note('already use a password of their own, which was kept. To give a new one, use Staff or the file Login IDs and passwords', existing.name);
      const give = password !== '' && !own;
      await this.prisma.user.update({ where: { id: existing.id }, data: { ...data, ...clear, ...(give ? await this.givenPassword(password) : {}) } });
      if (give) await this.signOut(existing.id);
      return 'updated';
    }
    const password = r.password('password', 'firstpassword');
    if (!password) throw new RowError('Password is missing');
    await this.prisma.user.create({ data: { salesTeamId, ...(await this.givenPassword(password)), branchId: actor.branchId, ...data } });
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
