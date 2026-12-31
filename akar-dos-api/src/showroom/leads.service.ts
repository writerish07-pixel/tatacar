import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { type Lead, Prisma, type PriceListItem, type VehicleType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PaginatedResult } from '../common/dto/pagination';
import type { AuthenticatedUser } from '../common/types';
import { detailsFor, documentKindsFor, isBoss, leadScope } from './access';
import { DOCUMENT_FIELDS } from './documents.service';
import type {
  CreateLeadDto, CreateQuotationDto, LeadDetailsDto, DriveInDto, DriveOutDto, FollowUpDto, ListDto, LostDto, RequestDriveDto, ReadyDriveDto, ScheduleDriveDto,
} from './dto';
import { calculateQuote, type PriceLine, PricingError } from './pricing.engine';
import { lineOf } from '../common/reporting';
import { colourOf, NO_COLOUR } from './colours';
import { carName, COD, coatingLines, TRC } from './pricing.columns';
import { bosses, type CarLimits, limitOf } from './seniors';
import { running, today } from './schemes.service';
import { SettingsService } from './settings.service';
import { type Work, WorkService } from './work.service';

const same = (value: string) => ({ equals: value, mode: 'insensitive' as const });
const PAGE = 30;
const minutesFromNow = (m: number): Date => new Date(Date.now() + m * 60000);

/** Enquiry, follow-up, test drive and quotation. */
@Injectable()
export class LeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly work: WorkService,
    private readonly settings: SettingsService,
  ) {}

  // ───────────── Enquiries ─────────────

  async list(user: AuthenticatedUser, query: ListDto) {
    const and: Prisma.LeadWhereInput[] = [leadScope(user)];
    const q = query.q?.trim();
    if (q) and.push({ OR: [{ name: { contains: q, mode: 'insensitive' } }, { mobile: { contains: q } }, ...(/^\d{1,8}$/.test(q) ? [{ number: Number(q) }] : [])] });
    const open: Prisma.LeadWhereInput = { stage: { notIn: ['BOOKED', 'DELIVERED', 'LOST'] } };
    if (query.view === 'due') and.push(open, { OR: [{ nextFollowUpAt: { lte: endOfToday() } }, { firstContactAt: null }] });
    else if (query.view === 'today') and.push({ createdAt: { gte: startOfToday() } });
    else if (query.view === 'lost') and.push({ stage: 'LOST' });
    else if (query.view === 'won') and.push({ stage: { in: ['BOOKED', 'DELIVERED'] } });
    else if (query.view === 'first') and.push(open, { firstContactAt: null });
    else if (query.view === 'new') and.push({ stage: 'NEW' });
    else if (query.view === 'contacted') and.push({ stage: 'CONTACTED' });
    else if (query.view === 'driven') and.push({ stage: 'TEST_DRIVEN' });
    else if (query.view === 'quoted') and.push({ stage: 'QUOTED' });
    else if (query.view === 'booked') and.push({ stage: 'BOOKED' });
    else if (query.view === 'delivered') and.push({ stage: 'DELIVERED' });
    else if (query.view === 'exchange') and.push(open, { oldCar: { not: null } });
    else if (query.view === 'loan') and.push({ purchaseMode: 'LOAN', stage: { not: 'LOST' } });
    else if (query.view !== 'all' && !q) and.push(open);
    const where = { AND: and };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.lead.findMany({
        where,
        orderBy: query.view === 'due' ? { nextFollowUpAt: 'asc' } : { createdAt: 'desc' },
        skip: (query.page - 1) * PAGE,
        take: PAGE,
        select: {
          id: true, number: true, name: true, mobile: true, model: true, fuel: true, stage: true, grade: true, source: true,
          nextFollowUpAt: true, firstContactAt: true, createdAt: true, assignedTo: { select: { name: true } },
        },
      }),
      this.prisma.lead.count({ where }),
    ]);
    return PaginatedResult.of(rows, total, query.page, PAGE);
  }

  async get(user: AuthenticatedUser, id: string) {
    const lead = await this.prisma.lead.findFirst({
      where: { AND: [{ id }, leadScope(user)] },
      include: {
        assignedTo: { select: { id: true, name: true, teamLeaderId: true } },
        activities: { orderBy: { createdAt: 'desc' }, take: 100 },
        testDrives: { orderBy: { createdAt: 'desc' }, include: { unit: { select: { vin: true, variant: true } } } },
        quotations: { orderBy: { version: 'desc' }, omit: { limits: true } },
        bookings: { orderBy: { createdAt: 'desc' }, select: { id: true, number: true, status: true } },
        documents: { where: documentKindsFor(user.role) === 'ALL' ? {} : { id: '' }, orderBy: { createdAt: 'asc' }, select: DOCUMENT_FIELDS },
      },
    });
    if (!lead) throw new NotFoundException('Enquiry not found');
    const { claimedAt, claimNote, claimClosedAt, lastCheckedAt, ...rest } = { ...lead, details: detailsFor(user, lead.details) };
    // The sales side must not see that the customer has been asked about a booking.
    if (!isBoss(user) && user.role !== 'CRM_EXEC' && user.role !== 'ACCOUNTS_MANAGER') return { ...rest, activities: rest.activities.filter((a) => a.type !== 'CUSTOMER_CHECK') };
    return { ...rest, claimedAt, claimNote, claimClosedAt, lastCheckedAt };
  }

  /** The part of the enquiry that the printed papers need. */
  async setDetails(user: AuthenticatedUser, id: string, dto: LeadDetailsDto) {
    return this.work.run(user, async (w) => {
      const lead = await this.forWork(w, user, id, true);
      const { name, altMobile, email, address, oldCar, ...rest } = dto;
      const own = Object.fromEntries(Object.entries({ name, altMobile, email, address, oldCar }).filter(([, v]) => v !== undefined).map(([k, v]) => [k, v?.trim() || null]));
      const details = { ...(lead.details as Record<string, string>) };
      for (const [k, v] of Object.entries(rest)) {
        if (v === undefined) continue;
        if (v.trim()) details[k] = v.trim();
        else delete details[k];
      }
      await w.tx.lead.update({ where: { id }, data: { ...own, details } });
      await w.record('lead.details', 'lead', id, { fields: Object.keys(dto) });
      return { id };
    });
  }

  async create(user: AuthenticatedUser, dto: CreateLeadDto) {
    if (!/^[6-9]\d{9}$/.test(dto.mobile)) throw new BadRequestException('Mobile must be a 10-digit Indian number');
    const car =
      (await this.prisma.priceListItem.findFirst({ where: { active: true, model: same(dto.model), fuel: same(dto.fuel) } })) ??
      (await this.prisma.inventoryUnit.findFirst({ where: { model: same(dto.model), fuel: same(dto.fuel) } }));
    if (!car) throw new BadRequestException(`${dto.model} ${dto.fuel} is not in the price list or stock`);
    const settings = await this.settings.get();

    const { teamOfId, ...details } = dto;
    return this.work.run(user, async (w) => {
      // Serialises enquiries so that "next in turn" and the duplicate check stay correct.
      await w.tx.$executeRaw`SELECT pg_advisory_xact_lock(7001)`;
      const open = await w.tx.lead.findFirst({
        where: { mobile: dto.mobile, stage: { notIn: ['DELIVERED', 'LOST'] } },
        include: { assignedTo: { select: { name: true } } },
      });
      if (open) throw new ConflictException(`This mobile already has open enquiry ${open.number}, handled by ${open.assignedTo.name}`);

      const sales = await this.pickSales(w, user, dto.assignedToId, car.vehicleType, teamOfId);
      const lead = await w.tx.lead.create({
        data: {
          ...details,
          model: car.model,
          fuel: car.fuel,
          vehicleType: car.vehicleType,
          expectedDate: dto.expectedDate ? new Date(dto.expectedDate) : null,
          assignedToId: sales.id,
          createdById: user.id,
          branchId: sales.branchId ?? user.branchId,
          nextFollowUpAt: minutesFromNow(settings.firstContactMinutes),
        },
      });
      await w.leadLog(lead.id, 'CREATED', `${dto.source}. Given to ${sales.name}`);
      await w.record('lead.created', 'lead', lead.id, { source: dto.source, assignedTo: sales.id });
      await this.askFirstContact(w, lead, settings.firstContactMinutes);
      return { id: lead.id, number: lead.number, assignedTo: sales.name };
    });
  }

  private askFirstContact(w: Work, lead: Lead, minutes: number): Promise<void> {
    return w.assign([lead.assignedToId], {
      type: 'FIRST_CONTACT',
      title: `Meet ${lead.name}`,
      description: `${lead.model} ${lead.fuel}, ${lead.source}`,
      entityType: 'lead',
      entityId: lead.id,
      dueAt: minutesFromNow(minutes),
      priority: 'HIGH',
    });
  }

  private async pickSales(w: Work, user: AuthenticatedUser, wanted: string | undefined, type: VehicleType, teamOfId?: string) {
    if (user.role === 'SALES') return w.tx.user.findUniqueOrThrow({ where: { id: user.id } });
    // The owner or GM may keep a customer: no salesperson is told.
    if (wanted === user.id && isBoss(user)) return w.tx.user.findUniqueOrThrow({ where: { id: user.id } });
    if (wanted) {
      const chosen = await w.tx.user.findUnique({ where: { id: wanted } });
      if (!chosen || chosen.status !== 'ACTIVE' || !['SALES', 'TL'].includes(chosen.role)) {
        throw new BadRequestException('Choose an active salesperson');
      }
      return chosen;
    }
    const team = await w.tx.user.findMany({
      where: { status: 'ACTIVE', role: 'SALES', vehicleType: { in: type === 'EV' ? ['EV', 'ALL'] : ['PV', 'ICE', 'ALL'] } },
      include: { leads: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } } },
    });
    if (teamOfId) {
      const everyone = new Map((await w.tx.user.findMany()).map((u) => [u.id, u]));
      const under = team.filter((u) => Object.values(lineOf(u, everyone)).some((s) => s?.id === teamOfId));
      if (under.length === 0) throw new BadRequestException('Nobody in this team sells this car. Choose another team');
      return nextInTurn(under);
    }
    const local = team.filter((u) => u.branchId === user.branchId);
    const pool = local.length > 0 ? local : team;
    if (pool.length === 0) throw new BadRequestException('No active salesperson for this car. Add one in Staff');
    return nextInTurn(pool);
  }

  /** Loads an enquiry this person may work on, locked until the change is saved. */
  private async forWork(w: Work, user: AuthenticatedUser, id: string, allowClosed = false): Promise<Lead> {
    await w.tx.$queryRaw`SELECT id FROM leads WHERE id = ${id} FOR UPDATE`;
    const lead = await w.tx.lead.findFirst({ where: { AND: [{ id }, leadScope(user)] } });
    if (!lead) throw new NotFoundException('Enquiry not found');
    if (!allowClosed && ['BOOKED', 'DELIVERED', 'LOST'].includes(lead.stage)) {
      throw new ConflictException(`This enquiry is already ${lead.stage.toLowerCase()}`);
    }
    return lead;
  }

  async followUp(user: AuthenticatedUser, id: string, dto: FollowUpDto) {
    const next = new Date(dto.nextFollowUpAt);
    if (next.getTime() < Date.now() - 60000) throw new BadRequestException('The next follow-up must be in the future');
    return this.work.run(user, async (w) => {
      const lead = await this.forWork(w, user, id);
      await w.leadLog(id, dto.type, dto.note);
      await w.finish(['FIRST_CONTACT', 'FOLLOW_UP'], id);
      await w.tx.lead.update({
        where: { id },
        data: {
          firstContactAt: lead.firstContactAt ?? new Date(),
          stage: lead.stage === 'NEW' ? 'CONTACTED' : lead.stage,
          grade: dto.grade ?? lead.grade,
          nextFollowUpAt: next,
          escalatedAt: null,
        },
      });
      await w.assign([lead.assignedToId], {
        type: 'FOLLOW_UP',
        title: `Follow up with ${lead.name}`,
        description: dto.note,
        entityType: 'lead',
        entityId: id,
        dueAt: next,
      });
      await w.record('lead.followed_up', 'lead', id, { type: dto.type });
      return { id };
    });
  }

  async lose(user: AuthenticatedUser, id: string, dto: LostDto) {
    return this.work.run(user, async (w) => {
      const lead = await this.forWork(w, user, id);
      await w.tx.lead.update({ where: { id }, data: { stage: 'LOST', lostReason: dto.reason, lostTo: dto.lostTo ?? null, nextFollowUpAt: null } });
      await w.finish(['FIRST_CONTACT', 'FOLLOW_UP', 'MAKE_QUOTATION'], id, 'CANCELLED');
      const drives = await w.tx.testDrive.findMany({ where: { leadId: id, status: { in: ['REQUESTED', 'WAITLISTED', 'SCHEDULED', 'READY'] } } });
      for (const d of drives) await w.finish(['PREPARE_DRIVE', 'GIVE_DRIVE'], d.id, 'CANCELLED');
      await w.tx.testDrive.updateMany({ where: { id: { in: drives.map((d) => d.id) } }, data: { status: 'CANCELLED' } });
      const quotes = await w.tx.quotation.findMany({ where: { leadId: id, status: 'PENDING_APPROVAL' } });
      for (const q of quotes) await w.finish('APPROVE_QUOTE', q.id, 'CANCELLED');
      await w.tx.quotation.updateMany({ where: { leadId: id, status: { in: ['PENDING_APPROVAL', 'APPROVED'] } }, data: { status: 'SUPERSEDED' } });
      await w.leadLog(id, 'LOST', [dto.reason, dto.lostTo && `Went to ${dto.lostTo}`].filter(Boolean).join('. '));
      await w.record('lead.lost', 'lead', id, { reason: dto.reason });
      await w.notify(await bosses(w, lead), 'INFO', `Lost: ${lead.name}`, `${dto.reason}. Marked by ${user.name}`, 'lead', id);
      return { id };
    });
  }

  async reassign(user: AuthenticatedUser, id: string, assignedToId: string) {
    const { firstContactMinutes } = await this.settings.get();
    return this.work.run(user, async (w) => {
      const lead = await this.forWork(w, user, id, true);
      if (['DELIVERED', 'LOST'].includes(lead.stage)) throw new ConflictException('This enquiry is closed');
      const to = await this.pickSales(w, user, assignedToId, lead.vehicleType);
      if (user.role === 'TL' && to.id !== user.id && to.teamLeaderId !== user.id) throw new ForbiddenException('Choose someone from your team');
      const updated = await w.tx.lead.update({ where: { id }, data: { assignedToId: to.id, escalatedAt: null } });
      await w.tx.booking.updateMany({ where: { leadId: id, status: 'ACTIVE' }, data: { salesId: to.id } });
      const bookings = await w.tx.booking.findMany({ where: { leadId: id, status: 'ACTIVE' }, select: { id: true } });
      // Open jobs move with the customer; only the salesperson's own ones.
      await w.tx.task.updateMany({
        where: { assignedToId: lead.assignedToId, entityId: { in: [id, ...bookings.map((b) => b.id)] }, status: { in: ['OPEN', 'IN_PROGRESS'] } },
        data: { assignedToId: to.id },
      });
      await w.leadLog(id, 'REASSIGNED', `Now with ${to.name}`);
      await w.record('lead.reassigned', 'lead', id, { from: lead.assignedToId, to: to.id });
      if (!updated.firstContactAt) await this.askFirstContact(w, updated, firstContactMinutes);
      await w.notify([to.id], 'INFO', `${lead.name} is now your customer`, `${lead.model} ${lead.fuel}`, 'lead', id);
      return { id, assignedTo: to.name };
    });
  }

  // ───────────── Test drives ─────────────

  async drives(user: AuthenticatedUser) {
    const drives = await this.prisma.testDrive.findMany({
      where: { lead: leadScope(user), OR: [{ status: { in: ['REQUESTED', 'WAITLISTED', 'SCHEDULED', 'READY', 'OUT'] } }, { inAt: { gte: startOfToday() } }] },
      orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'asc' }],
      include: {
        lead: { select: { id: true, name: true, mobile: true, assignedTo: { select: { name: true } } } },
        unit: { select: { id: true, vin: true, variant: true } },
      },
    });
    const demos = await this.prisma.inventoryUnit.findMany({
      where: { status: 'DEMO' },
      include: { testDrives: { where: { kmIn: { not: null } }, orderBy: { inAt: 'desc' }, take: 1, select: { kmIn: true } } },
    });
    return { drives, demos: demos.map(({ testDrives, ...d }) => ({ ...d, lastKm: testDrives[0]?.kmIn ?? null })) };
  }

  async requestDrive(user: AuthenticatedUser, leadId: string, dto: RequestDriveDto) {
    return this.work.run(user, async (w) => {
      const lead = await this.forWork(w, user, leadId);
      const live = await w.tx.testDrive.findFirst({ where: { leadId, status: { in: ['REQUESTED', 'WAITLISTED', 'SCHEDULED', 'READY', 'OUT'] } } });
      if (live) throw new ConflictException('A test drive is already in progress for this customer');
      const demo = await w.tx.inventoryUnit.count({ where: { status: 'DEMO', model: same(lead.model), fuel: same(lead.fuel) } });
      const drive = await w.tx.testDrive.create({
        data: {
          leadId, model: lead.model, fuel: lead.fuel, requestedById: user.id,
          status: demo > 0 ? 'REQUESTED' : 'WAITLISTED',
          preferredAt: dto.preferredAt ? new Date(dto.preferredAt) : null,
        },
      });
      await w.leadLog(leadId, 'TEST_DRIVE', demo > 0 ? 'Requested' : 'No demo car now. Put on the waiting list');
      await w.record('test_drive.requested', 'test_drive', drive.id, { status: drive.status });
      if (demo > 0) await this.askPlan(w, drive.id, lead, drive.preferredAt);
      else {
        const desk = await w.usersWithRole(['TD_COORDINATOR'], lead.branchId);
        await w.notify(desk.map((d) => d.id), 'ALERT', `No demo car: ${lead.model} ${lead.fuel}`, `${lead.name} is waiting for a test drive`, 'test_drive', drive.id);
      }
      return { id: drive.id, status: drive.status };
    });
  }

  private async askPlan(w: Work, driveId: string, lead: Pick<Lead, 'name' | 'model' | 'fuel' | 'branchId'>, at: Date | null): Promise<void> {
    const desk = await w.usersWithRole(['TD_COORDINATOR'], lead.branchId);
    await w.assign(desk.map((d) => d.id), {
      type: 'PREPARE_DRIVE', title: `Get ${lead.model} ${lead.fuel} ready for ${lead.name}`, description: at ? `For ${at.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : 'The customer is waiting', dueAt: at, entityType: 'test_drive', entityId: driveId, priority: 'HIGH',
    });
  }

  /** Runs whenever a demo car may have become free. */
  async releaseWaitingDrives(w: Work): Promise<void> {
    const waiting = await w.tx.testDrive.findMany({ where: { status: 'WAITLISTED' }, orderBy: { createdAt: 'asc' }, include: { lead: true } });
    for (const d of waiting) {
      const demo = await w.tx.inventoryUnit.count({ where: { status: 'DEMO', model: same(d.model), fuel: same(d.fuel) } });
      if (demo === 0) continue;
      await w.tx.testDrive.update({ where: { id: d.id }, data: { status: 'REQUESTED' } });
      await this.askPlan(w, d.id, d.lead, d.preferredAt);
      await w.notify([d.lead.assignedToId], 'INFO', `Demo car ready for ${d.lead.name}`, `${d.model} ${d.fuel}`, 'lead', d.leadId);
    }
  }

  /** The customer's own salesperson, their seniors, or the test drive desk. */
  private async mayDrive(user: AuthenticatedUser, lead: Lead): Promise<void> {
    if (user.role === 'TD_COORDINATOR') return;
    const seen = await this.prisma.lead.count({ where: { AND: [{ id: lead.id }, leadScope(user)] } });
    if (seen === 0) throw new NotFoundException('Test drive not found');
  }

  private async drive(w: Work, id: string, ...allowed: string[]) {
    await w.tx.$queryRaw`SELECT id FROM test_drives WHERE id = ${id} FOR UPDATE`;
    const d = await w.tx.testDrive.findUnique({ where: { id }, include: { lead: true } });
    if (!d) throw new NotFoundException('Test drive not found');
    if (!allowed.includes(d.status)) throw new ConflictException(`This test drive is ${d.status.toLowerCase()}`);
    return d;
  }

  async scheduleDrive(user: AuthenticatedUser, id: string, dto: ScheduleDriveDto) {
    const { testDriveMinutes } = await this.settings.get();
    const at = new Date(dto.scheduledAt);
    if (at.getTime() < Date.now() - 5 * 60000) throw new BadRequestException('Choose a time in the future');
    return this.work.run(user, async (w) => {
      const d = await this.drive(w, id, 'REQUESTED', 'WAITLISTED', 'SCHEDULED');
      // Locks the car, so two people cannot book the same slot together.
      await w.tx.$queryRaw`SELECT id FROM inventory_units WHERE id = ${dto.unitId} FOR UPDATE`;
      const unit = await w.tx.inventoryUnit.findUnique({ where: { id: dto.unitId } });
      if (!unit || unit.status !== 'DEMO') throw new BadRequestException('Choose a demo car');
      if (unit.model.toLowerCase() !== d.model.toLowerCase() || unit.fuel.toLowerCase() !== d.fuel.toLowerCase()) {
        throw new BadRequestException(`The customer asked for ${d.model} ${d.fuel}`);
      }
      const gap = testDriveMinutes * 60000;
      const clash = await w.tx.testDrive.findFirst({
        where: { id: { not: id }, unitId: unit.id, status: { in: ['SCHEDULED', 'OUT'] }, scheduledAt: { gt: new Date(at.getTime() - gap), lt: new Date(at.getTime() + gap) } },
      });
      if (clash) throw new ConflictException('This demo car is already booked around that time');
      await w.tx.testDrive.update({ where: { id }, data: { status: 'SCHEDULED', unitId: unit.id, scheduledAt: at } });
      // The desk still has to get the car ready, now at the new time.
      await w.finish('PREPARE_DRIVE', id, 'CANCELLED');
      await this.askPlan(w, id, d.lead, at);
      await w.leadLog(d.leadId, 'TEST_DRIVE', 'Scheduled');
      await w.record('test_drive.scheduled', 'test_drive', id, { unitId: unit.id, at: at.toISOString() });
      await w.notify([d.lead.assignedToId], 'INFO', `Test drive fixed for ${d.lead.name}`, `${carName(unit)}`, 'lead', d.leadId);
      return { id };
    });
  }

  /** The coordinator hands the car over: the salesperson is told at once. */
  async driveReady(user: AuthenticatedUser, id: string, dto: ReadyDriveDto) {
    return this.work.run(user, async (w) => {
      const d = await this.drive(w, id, 'REQUESTED', 'WAITLISTED', 'SCHEDULED');
      await w.tx.$queryRaw`SELECT id FROM inventory_units WHERE id = ${dto.unitId} FOR UPDATE`;
      const unit = await w.tx.inventoryUnit.findUnique({ where: { id: dto.unitId } });
      if (!unit || unit.status !== 'DEMO') throw new BadRequestException('Choose a demo car');
      if (unit.model.toLowerCase() !== d.model.toLowerCase() || unit.fuel.toLowerCase() !== d.fuel.toLowerCase()) {
        throw new BadRequestException(`The customer asked for ${d.model} ${d.fuel}`);
      }
      const other = await w.tx.testDrive.findFirst({ where: { id: { not: id }, unitId: unit.id, status: { in: ['READY', 'OUT'] } }, include: { lead: true } });
      if (other) throw new ConflictException(`This demo car is with ${other.lead.name} now`);
      await w.tx.testDrive.update({ where: { id }, data: { status: 'READY', unitId: unit.id } });
      await w.finish('PREPARE_DRIVE', id);
      await w.assign([d.lead.assignedToId], {
        type: 'GIVE_DRIVE', title: `Car ready: take ${d.lead.name} for the test drive`, description: `${carName(unit)}, ${unit.colour}`, entityType: 'test_drive', entityId: id, priority: 'HIGH',
      });
      await w.leadLog(d.leadId, 'TEST_DRIVE', 'Car ready');
      await w.record('test_drive.ready', 'test_drive', id, { unitId: unit.id });
      return { id };
    });
  }

  async driveOut(user: AuthenticatedUser, id: string, dto: DriveOutDto) {
    return this.work.run(user, async (w) => {
      const d = await this.drive(w, id, 'READY');
      await this.mayDrive(user, d.lead);
      await w.tx.$queryRaw`SELECT id FROM inventory_units WHERE id = ${d.unitId} FOR UPDATE`;
      const out = await w.tx.testDrive.findFirst({ where: { unitId: d.unitId, status: 'OUT' } });
      if (out) throw new ConflictException('This demo car is already out');
      const last = await w.tx.testDrive.findFirst({ where: { unitId: d.unitId, kmIn: { not: null } }, orderBy: { inAt: 'desc' } });
      if (last?.kmIn && dto.kmOut < last.kmIn) throw new BadRequestException(`Kilometres cannot be less than ${last.kmIn}, the last reading`);
      const gap = last?.kmIn ? dto.kmOut - last.kmIn : 0;
      await w.tx.testDrive.update({ where: { id }, data: { status: 'OUT', outAt: new Date(), licenceNo: dto.licenceNo.trim().toUpperCase(), kmOut: dto.kmOut } });
      await w.record('test_drive.out', 'test_drive', id, { kmOut: dto.kmOut, unrecordedKm: gap });
      if (gap > 5) {
        const gm = await w.usersWithRole(['GM']);
        await w.notify(gm.map((g) => g.id), 'ALERT', `${gap} km not recorded on a demo car`, `Before the drive for ${d.lead.name}`, 'test_drive', id);
      }
      return { id };
    });
  }

  async driveIn(user: AuthenticatedUser, id: string, dto: DriveInDto) {
    return this.work.run(user, async (w) => {
      const d = await this.drive(w, id, 'OUT');
      await this.mayDrive(user, d.lead);
      if (dto.kmIn < (d.kmOut ?? 0)) throw new BadRequestException(`Kilometres cannot be less than ${d.kmOut}, the reading when it left`);
      await w.tx.testDrive.update({ where: { id }, data: { status: 'DONE', inAt: new Date(), kmIn: dto.kmIn, feedback: dto.feedback } });
      await w.finish('GIVE_DRIVE', id);
      await w.leadLog(d.leadId, 'TEST_DRIVE', `Given. ${dto.feedback}`);
      const desk = await w.usersWithRole(['TD_COORDINATOR'], d.lead.branchId);
      await w.notify(desk.map((u) => u.id), 'INFO', `Demo car back: ${d.model} ${d.fuel}`, `${d.lead.name}, ${dto.kmIn} km`, 'test_drive', id);
      await w.record('test_drive.done', 'test_drive', id, { km: dto.kmIn - (d.kmOut ?? 0) });
      if (['NEW', 'CONTACTED'].includes(d.lead.stage)) {
        await w.tx.lead.update({ where: { id: d.leadId }, data: { stage: 'TEST_DRIVEN', firstContactAt: d.lead.firstContactAt ?? new Date() } });
        await w.finish('FIRST_CONTACT', d.leadId);
        await w.assign([d.lead.assignedToId], {
          type: 'MAKE_QUOTATION', title: `Make a quotation for ${d.lead.name}`, description: dto.feedback, entityType: 'lead', entityId: d.leadId, priority: 'HIGH',
        });
      }
      return { id };
    });
  }

  async cancelDrive(user: AuthenticatedUser, id: string, reason: string) {
    return this.work.run(user, async (w) => {
      const d = await this.drive(w, id, 'REQUESTED', 'WAITLISTED', 'SCHEDULED', 'READY');
      if (user.role !== 'TD_COORDINATOR') await this.forWork(w, user, d.leadId, true);
      await w.tx.testDrive.update({ where: { id }, data: { status: 'CANCELLED' } });
      await w.finish(['PREPARE_DRIVE', 'GIVE_DRIVE'], id, 'CANCELLED');
      await w.leadLog(d.leadId, 'TEST_DRIVE', `Cancelled. ${reason}`);
      await w.record('test_drive.cancelled', 'test_drive', id, {}, reason);
      await w.notify([d.lead.assignedToId], 'INFO', `Test drive cancelled: ${d.lead.name}`, reason, 'lead', d.leadId);
      return { id };
    });
  }

  // ───────────── Quotations ─────────────

  private async price(tx: Prisma.TransactionClient, dto: CreateQuotationDto) {
    const settings = await this.settings.get(tx);
    const item = await tx.priceListItem.findUnique({ where: { id: dto.priceListId } });
    if (!item?.active) throw new BadRequestException('Choose a car from the price list');
    const ids = [...new Set(dto.accessoryIds)];
    const accessories = await tx.accessory.findMany({ where: { id: { in: ids }, active: true } });
    if (dto.sss && dto.chosenCodes.some((c) => c.startsWith('DISCOUNT:SSS'))) throw new BadRequestException('The SSS offer of the scheme letter is already chosen. Leave the SSS amount empty');
    if (accessories.length !== ids.length) throw new BadRequestException('An accessory is no longer in the list');
    try {
      const breakdown = calculateQuote({
        exShowroom: Number(item.exShowroom),
        lines: [...running(item.lines as unknown as PriceLine[]).filter((l) => l.code !== TRC || settings.chargeTrc), ...coatingLines(settings.coatings)],
        chosenCodes: dto.chosenCodes,
        additionalDiscount: dto.additionalDiscount,
        sss: dto.sss ?? 0,
        accessories: accessories.map((a) => ({ name: a.name, price: Number(a.price) })),
        tcs: { enabled: settings.tcsEnabled, threshold: settings.tcsThreshold, ratePercent: settings.tcsRatePercent },
      });
      const extra = Math.round((breakdown.additionalDiscount + breakdown.sss) * 100) / 100;
      return { item, breakdown, settings, extra, limits: carLimits(item, dto.chosenCodes) };
    } catch (err) {
      if (err instanceof PricingError) throw new BadRequestException(err.message);
      throw err;
    }
  }

  async preview(user: AuthenticatedUser, dto: CreateQuotationDto) {
    const { breakdown, extra, limits } = await this.price(this.prisma, dto);
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    return { ...breakdown, needsApproval: extra > 0 && extra > limitOf(me, limits) };
  }

  async quote(user: AuthenticatedUser, leadId: string, dto: CreateQuotationDto) {
    return this.work.run(user, async (w) => {
      const lead = await this.forWork(w, user, leadId);
      const { item, breakdown, settings, extra, limits } = await this.price(w.tx, dto);
      const me = await w.tx.user.findUniqueOrThrow({ where: { id: user.id } });
      const allowed = extra === 0 || extra <= limitOf(me, limits);
      const { finance, ...choices } = dto;

      const old = await w.tx.quotation.findMany({ where: { leadId, status: { in: ['PENDING_APPROVAL', 'APPROVED'] } }, select: { id: true } });
      for (const o of old) await w.finish('APPROVE_QUOTE', o.id, 'CANCELLED');
      await w.tx.quotation.updateMany({ where: { id: { in: old.map((o) => o.id) } }, data: { status: 'SUPERSEDED' } });

      const version = (await w.tx.quotation.count({ where: { leadId } })) + 1;
      const q = await w.tx.quotation.create({
        data: {
          leadId, version, model: item.model, fuel: item.fuel, variant: item.variant, modelYear: item.modelYear, colour: dto.colour === NO_COLOUR ? NO_COLOUR : await colourOf(w.tx, item, dto.colour),
          exShowroom: breakdown.exShowroom,
          breakdown: breakdown as unknown as Prisma.InputJsonValue,
          choices: choices as unknown as Prisma.InputJsonValue,
          finance: finance ? (finance as unknown as Prisma.InputJsonValue) : undefined,
          limits: limits as unknown as Prisma.InputJsonValue,
          additionalDiscount: extra,
          accessoryTotal: breakdown.accessoryTotal,
          total: breakdown.total,
          status: allowed ? 'APPROVED' : 'PENDING_APPROVAL',
          validUntil: validUntil(item, dto.chosenCodes, settings.quotationValidDays),
          createdById: user.id,
          createdByName: user.name,
        },
      });
      // Another model may have been chosen after the drive; the enquiry follows it.
      await w.tx.lead.update({
        where: { id: leadId },
        data: { stage: 'QUOTED', model: item.model, fuel: item.fuel, variant: item.variant, colour: q.colour === NO_COLOUR ? null : q.colour, vehicleType: item.vehicleType, firstContactAt: lead.firstContactAt ?? new Date(), ...(finance ? { purchaseMode: 'LOAN' as const } : {}) },
      });
      await w.finish(['MAKE_QUOTATION', 'FIRST_CONTACT'], leadId);
      w.refresh(await w.usersWithRole(['GM', 'OWNER']));
      await w.leadLog(leadId, 'QUOTATION', `Version ${version}, ₹${breakdown.total.toLocaleString('en-IN')}${allowed ? '' : ', discount needs approval when booked'}`);
      await w.record('quotation.created', 'quotation', q.id, { total: breakdown.total, additionalDiscount: extra, status: q.status });
      return { id: q.id, status: q.status, total: breakdown.total };
    });
  }

  /** Saved quotations, newest version only. Search by mobile to find a customer's. The views today and all have every version, also of booked and lost customers. */
  async listQuotations(user: AuthenticatedUser, query: ListDto) {
    const q = query.q?.trim();
    const where: Prisma.QuotationWhereInput = {
      AND: [
        { lead: leadScope(user) },
        query.view === 'all' ? {} : query.view === 'today' ? { createdAt: { gte: startOfToday() } } : query.view === 'incomplete' ? { status: { in: ['APPROVED', 'PENDING_APPROVAL'] }, colour: NO_COLOUR, lead: { stage: { notIn: ['BOOKED', 'DELIVERED', 'LOST'] } } } : { status: { in: ['APPROVED', 'PENDING_APPROVAL'] }, colour: { not: NO_COLOUR }, lead: { stage: { notIn: ['BOOKED', 'DELIVERED', 'LOST'] } } },
        q ? { lead: { OR: [{ mobile: { contains: q } }, { name: { contains: q, mode: 'insensitive' } }] } } : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.quotation.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (query.page - 1) * PAGE, take: PAGE,
        select: {
          id: true, number: true, version: true, model: true, fuel: true, variant: true, colour: true, total: true, status: true, validUntil: true, createdAt: true, createdByName: true,
          lead: { select: { id: true, name: true, mobile: true, stage: true, assignedTo: { select: { name: true } } } },
        },
      }),
      this.prisma.quotation.count({ where }),
    ]);
    return PaginatedResult.of(rows, total, query.page, PAGE);
  }

  async getQuotation(user: AuthenticatedUser, id: string) {
    const q = await this.prisma.quotation.findFirst({
      where: { id, lead: leadScope(user) },
      omit: { limits: true },
      include: { bookings: { where: { status: { not: 'CANCELLED' } }, select: { id: true, number: true, unit: { select: { vin: true, engineNo: true } }, steps: { where: { code: 'APPROVAL' }, select: { status: true } } } }, lead: { select: { id: true, name: true, mobile: true, stage: true, email: true, address: true, details: true, assignedTo: { select: { name: true } } } } },
    });
    if (!q) throw new NotFoundException('Quotation not found');
    return { ...q, settings: await this.settings.get() };
  }
}

/** A quotation does not outlive the offers in it. After the end of a letter Tata continues it, so then only the usual days count. */
function validUntil(item: PriceListItem, codes: string[], days: number): Date {
  const ends = (item.lines as unknown as PriceLine[]).filter((l) => codes.includes(l.code)).flatMap((l) => [l.until, l.ends]).filter((d): d is string => Boolean(d) && d! >= today());
  // Kept as a date. A booking is taken until that day is over.
  return new Date(Math.min(Date.now() + days * 86400000, ...ends.map((d) => new Date(d).getTime())));
}

/**
 * The scrap certificate on a Safari or Harrier, and the corporate offer on an
 * EV, come out of the same money as the extra discount, so they lower the limit.
 */
function carLimits(item: PriceListItem, codes: string[]): CarLimits {
  const lines = (item.lines as unknown as PriceLine[]).filter((l) => codes.includes(l.code));
  const used = lines.filter((l) => (l.code === COD && /^(safari|harrier)/i.test(item.model)) || (l.group === 'CORPORATE' && item.vehicleType === 'EV')).reduce((s, l) => s + l.amount, 0);
  const left = (cap: Prisma.Decimal | null) => (cap === null ? null : Math.max(0, Number(cap) - used));
  return { sales: left(item.salesCap), leader: left(item.leaderCap), manager: left(item.managerCap) };
}

/** Whoever has waited longest since their last customer. */
function nextInTurn<T extends { name: string; leads: Array<{ createdAt: Date }> }>(pool: T[]): T {
  return [...pool].sort((a, b) => (a.leads[0]?.createdAt.getTime() ?? 0) - (b.leads[0]?.createdAt.getTime() ?? 0) || a.name.localeCompare(b.name))[0];
}

export function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}
export function endOfToday(): Date {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d;
}
