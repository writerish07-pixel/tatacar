import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, UserRole, type VehicleType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PasswordService } from '../auth/password.service';
import { lineOf, placeUnder } from '../common/reporting';
import type { AuthenticatedUser } from '../common/types';
import type { PriceLine } from './pricing.engine';
import { BookingsService, listOf } from './bookings.service';
import { LeadsService } from './leads.service';
import { SettingsService } from './settings.service';
import { WorkService } from './work.service';

export type ImportKind = 'stock' | 'prices' | 'accessories' | 'staff' | 'leads';
type Cell = string | number | boolean | null | undefined;
type Row = Record<string, Cell>;
export interface ImportResult {
  added: number;
  updated: number;
  errors: Array<{ row: number; message: string }>;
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
    const y = this.number('Year', 'year', 'modelyear', 'mfgyear', 'my');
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
      this.prisma.priceListItem.findMany({ where: { active: true }, orderBy: [{ model: 'asc' }, { exShowroom: 'asc' }] }),
      this.prisma.inventoryUnit.groupBy({ by: ['vehicleType', 'model', 'fuel', 'variant', 'colour', 'modelYear', 'status'], where: { status: { not: 'DELIVERED' } }, _count: true }),
      this.prisma.accessory.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
      this.prisma.user.findMany({
        select: { id: true, name: true, role: true, status: true, vehicleType: true, teamLeaderId: true, managerId: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    const byId = new Map(staff.map((s) => [s.id, s]));
    return {
      prices,
      accessories,
      staff: staff
        .filter((s) => s.status === 'ACTIVE' && ['SALES', 'TL'].includes(s.role))
        .map((s) => ({ id: s.id, name: s.name, role: s.role, vehicleType: s.vehicleType, ...lineOf(s, byId) })),
      stock: units.map(({ _count, ...u }) => ({ ...u, count: _count })),
      cars: await this.cars(),
      bookingDocuments: listOf((await this.settings.get()).bookingDocuments),
    };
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

  async import(actor: AuthenticatedUser, kind: ImportKind, rows: Row[]): Promise<ImportResult> {
    const result: ImportResult = { added: 0, updated: 0, errors: [] };
    const run = { stock: this.stockRow, prices: this.priceRow, accessories: this.accessoryRow, staff: this.staffRow, leads: this.leadRow }[kind];
    for (const [i, raw] of rows.entries()) {
      if (Object.values(raw).every((v) => v === null || v === undefined || String(v).trim() === '')) continue;
      try {
        result[await run.call(this, actor, new RowReader(raw))] += 1;
      } catch (err) {
        // Row 1 of the sheet is the heading.
        const known = err instanceof RowError || (typeof err === 'object' && err !== null && 'getStatus' in err);
        if (!known) throw err;
        result.errors.push({ row: i + 2, message: (err as Error).message });
      }
    }
    await this.work.run(actor, async (w) => {
      await w.record('import.done', 'import', kind, { added: result.added, updated: result.updated, errors: result.errors.length });
      if (kind === 'stock') {
        await this.bookings.allotWaiting(w);
        await this.leads.releaseWaitingDrives(w);
      }
    });
    return result;
  }

  private async stockRow(_actor: AuthenticatedUser, r: RowReader): Promise<'added' | 'updated'> {
    const vin = r.need('Chassis number', 'vin', 'chassisno', 'chassisnumber', 'chassis', 'vinno').toUpperCase().replace(/\s/g, '');
    if (!/^[A-Z0-9]{6,20}$/.test(vin)) throw new RowError('Chassis number is not valid');
    const fuel = r.need('Fuel', 'fuel', 'fueltype');
    const given = r.text('status', 'stockstatus').toUpperCase().replace(/[\s-]/g, '_');
    const map: Record<string, 'AVAILABLE' | 'DEMO' | 'TRANSIT' | 'BLOCKED'> = {
      '': 'AVAILABLE', AVAILABLE: 'AVAILABLE', FREE: 'AVAILABLE', IN_YARD: 'AVAILABLE', DEMO: 'DEMO', TRANSIT: 'TRANSIT', IN_TRANSIT: 'TRANSIT', BLOCKED: 'BLOCKED',
    };
    if (!map[given]) throw new RowError('Status must be Available, Demo, Transit or Blocked');
    const data = {
      vehicleType: vehicleType(r, fuel),
      model: r.need('Model', 'model', 'modelname'),
      fuel,
      variant: r.need('Variant', 'variant', 'varient'),
      colour: r.need('Colour', 'colour', 'color'),
      modelYear: r.year(),
      stockDate: r.date('Stock date', 'stockdate', 'stockentrydate', 'date', 'receiveddate'),
      location: r.text('location', 'yard') || null,
      keyNumber: r.text('keynumber', 'keyno') || null,
    };
    const existing = await this.prisma.inventoryUnit.findUnique({ where: { vin } });
    if (!existing) {
      await this.prisma.inventoryUnit.create({ data: { vin, ...data, status: map[given] } });
      return 'added';
    }
    if (existing.status === 'ALLOCATED' || existing.status === 'DELIVERED') {
      const changed = (['model', 'fuel', 'variant', 'colour'] as const).some((k) => existing[k].toLowerCase() !== data[k].toLowerCase());
      if (changed) throw new RowError(`Car ${vin} is already ${existing.status.toLowerCase()}; its model, fuel, variant and colour cannot change`);
      await this.prisma.inventoryUnit.update({ where: { vin }, data: { location: data.location, keyNumber: data.keyNumber } });
      return 'updated';
    }
    // The update carries the old status, so a car allotted a moment ago is not freed.
    const done = await this.prisma.inventoryUnit.updateMany({ where: { vin, status: existing.status }, data: { ...data, status: map[given] } });
    if (done.count === 0) throw new RowError(`Car ${vin} changed during the import. Import it again`);
    return 'updated';
  }

  /** "Colours" lists every colour the variant comes in. Extra columns named "Discount: X", "Charge: X" or "Optional: X" become price lines. */
  private async priceRow(_actor: AuthenticatedUser, r: RowReader): Promise<'added' | 'updated'> {
    const fuel = r.need('Fuel', 'fuel', 'fueltype');
    const lines: PriceLine[] = [];
    for (const [header, value] of Object.entries(r.raw)) {
      const m = /^\s*(discount|charge|optional)\s*:\s*(.+?)\s*$/i.exec(header);
      if (!m || value === null || value === undefined || String(value).trim() === '') continue;
      const amount = Number(String(value).replace(/[₹,\s]/g, ''));
      if (!Number.isFinite(amount) || amount < 0) throw new RowError(`${header} is not a number`);
      if (amount === 0) continue;
      const kind = m[1].toLowerCase();
      lines.push({
        code: `${kind}:${m[2]}`.toUpperCase(),
        label: m[2],
        kind: kind === 'discount' ? 'DISCOUNT' : 'CHARGE',
        amount,
        optional: kind !== 'charge',
      });
    }
    const colours = [...new Map(r.text('colours', 'colors', 'colour', 'color').split(/[,;|/]/).map((c) => c.trim()).filter(Boolean).map((c) => [c.toLowerCase(), c])).values()];
    const exShowroom = r.number('Ex-showroom price', 'exshowroom', 'exshowroomprice', 'esp');
    if (exShowroom <= 0) throw new RowError('Ex-showroom price must be more than zero');
    const key = { model: r.need('Model', 'model', 'modelname'), fuel, variant: r.need('Variant', 'variant', 'varient'), modelYear: r.year() };
    const data = { vehicleType: vehicleType(r, fuel), exShowroom, lines: lines as unknown as Prisma.InputJsonValue, active: true, ...(colours.length > 0 ? { colours } : {}) };
    const existing = await this.prisma.priceListItem.findFirst({
      where: { model: same(key.model), fuel: same(key.fuel), variant: same(key.variant), modelYear: key.modelYear },
    });
    if (existing) await this.prisma.priceListItem.update({ where: { id: existing.id }, data });
    else await this.prisma.priceListItem.create({ data: { ...key, ...data } });
    return existing ? 'updated' : 'added';
  }

  private async accessoryRow(_actor: AuthenticatedUser, r: RowReader): Promise<'added' | 'updated'> {
    const name = r.need('Accessory name', 'name', 'accessory', 'accessoryname', 'item');
    const model = r.text('model', 'modelname') || 'ALL';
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
