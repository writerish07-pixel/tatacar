import { ConflictException, Injectable, Logger, NotFoundException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Prisma, type TestDriveStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedUser } from '../common/types';
import { bookingScope, leadScope, SALES_SIDE } from './access';
import { NO_COLOUR } from './colours';
import { BookingsService } from './bookings.service';
import type { CustomerCheckDto, RangeDto } from './dto';
import { endOfToday, LeadsService, startOfToday } from './leads.service';
import { bosses } from './seniors';
import { SchemesService } from './schemes.service';
import { SettingsService } from './settings.service';
import { STEP_BY_CODE } from './steps.engine';
import { SYSTEM, type Work, WorkService } from './work.service';

const DAY = 86400000;
const EVERY = 5 * 60000;

/** Customer checks, late-work reminders and reports. */
@Injectable()
export class ControlService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ControlService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly work: WorkService,
    private readonly settings: SettingsService,
    private readonly bookings: BookingsService,
    private readonly leads: LeadsService,
    private readonly schemes: SchemesService,
  ) {}

  onModuleInit(): void {
    if (process.env.DISABLE_REMINDERS === '1') return;
    this.timer = setInterval(() => {
      this.sweep().catch((err: unknown) => this.logger.error('Reminder run failed', err instanceof Error ? err.stack : String(err)));
    }, EVERY);
  }
  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  // ───────────── "Have you booked?" checks ─────────────

  /** Open customers, and recently lost ones: the two places a hidden booking can sit. */
  private async dueWhere(tx: Prisma.TransactionClient): Promise<Prisma.LeadWhereInput> {
    const { customerCheckDays } = await this.settings.get(tx);
    const before = new Date(Date.now() - customerCheckDays * DAY);
    return {
      claimedAt: null,
      createdAt: { lte: before },
      AND: [
        { OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lte: before } }] },
        {
          OR: [
            { stage: { in: ['CONTACTED', 'TEST_DRIVEN', 'QUOTED'] } },
            { stage: 'LOST', lastCheckedAt: null, updatedAt: { gte: new Date(Date.now() - 90 * DAY) }, bookings: { none: {} } },
          ],
        },
      ],
    };
  }

  async checks() {
    const select = {
      id: true, number: true, name: true, mobile: true, model: true, stage: true, createdAt: true, lastCheckedAt: true, claimedAt: true, claimNote: true,
      assignedTo: { select: { name: true } },
    } satisfies Prisma.LeadSelect;
    const [due, claims] = await Promise.all([
      this.prisma.lead.findMany({ where: await this.dueWhere(this.prisma), orderBy: { createdAt: 'asc' }, take: 100, select }),
      this.prisma.lead.findMany({ where: { claimedAt: { not: null }, claimClosedAt: null }, orderBy: { claimedAt: 'asc' }, select }),
    ]);
    return { due, claims };
  }

  async recordCheck(user: AuthenticatedUser, leadId: string, dto: CustomerCheckDto) {
    return this.work.run(user, async (w) => {
      await w.tx.$queryRaw`SELECT id FROM leads WHERE id = ${leadId} FOR UPDATE`;
      const lead = await w.tx.lead.findUnique({ where: { id: leadId }, include: { assignedTo: true, bookings: { where: { status: { not: 'CANCELLED' } } } } });
      if (!lead) throw new NotFoundException('Enquiry not found');
      const claim = dto.outcome === 'BOOKED_WITH_US' && lead.bookings.length === 0;
      await w.tx.lead.update({ where: { id: leadId }, data: { lastCheckedAt: new Date(), ...(claim ? { claimedAt: new Date(), claimNote: dto.note ?? null, claimClosedAt: null } : {}) } });
      await w.leadLog(leadId, 'CUSTOMER_CHECK', [dto.outcome.toLowerCase().replaceAll('_', ' '), dto.note].filter(Boolean).join('. '));
      await w.record('customer.checked', 'lead', leadId, { outcome: dto.outcome });
      if (claim) {
        // The salesperson and their team leader are deliberately not told.
        const people = await w.usersWithRole(['GM', 'OWNER', 'ACCOUNTS_MANAGER']);
        await w.assign(people.map((p) => p.id), {
          type: 'HIDDEN_BOOKING',
          title: `Customer says booked, no booking found: ${lead.name}`,
          description: `Salesperson ${lead.assignedTo.name}. ${dto.note ?? ''}`.trim(),
          entityType: 'check', entityId: leadId, priority: 'URGENT',
        });
      }
      if ((await w.tx.lead.count({ where: await this.dueWhere(w.tx) })) === 0) await w.finish('CUSTOMER_CHECKS', 'checks');
      return { id: leadId, claim };
    });
  }

  async closeClaim(user: AuthenticatedUser, leadId: string, note: string) {
    return this.work.run(user, async (w) => {
      const done = await w.tx.lead.updateMany({ where: { id: leadId, claimedAt: { not: null }, claimClosedAt: null }, data: { claimClosedAt: new Date() } });
      if (done.count === 0) throw new ConflictException('This is already closed');
      await w.finish('HIDDEN_BOOKING', leadId);
      await w.leadLog(leadId, 'CUSTOMER_CHECK', `Closed. ${note}`);
      await w.record('customer.claim_closed', 'lead', leadId, {}, note);
      return { id: leadId };
    });
  }

  // ───────────── Late work ─────────────

  async sweep(): Promise<void> {
    const settings = await this.settings.get();
    await this.work.run(SYSTEM, async (w) => {
      const [{ free }] = await w.tx.$queryRaw<Array<{ free: boolean }>>`SELECT pg_try_advisory_xact_lock(7003) AS free`;
      if (!free) return;
      await this.bookings.allotWaiting(w);
      await this.leads.releaseWaitingDrives(w);
      await this.schemes.remind(w);
      await this.lateLeads(w);
      await this.lateSteps(w, settings.stepReminderHours);
      const due = await w.tx.lead.count({ where: await this.dueWhere(w.tx) });
      if (due > 0) {
        const crm = await w.usersWithRole(['CRM_EXEC']);
        await w.assign(crm.map((c) => c.id), { type: 'CUSTOMER_CHECKS', title: 'Ask customers if they have booked', description: `${due} to call`, entityType: 'checks', entityId: 'checks' });
      }
    });
  }

  private async lateLeads(w: Work): Promise<void> {
    const now = Date.now();
    const late = await w.tx.lead.findMany({
      where: {
        stage: { notIn: ['BOOKED', 'DELIVERED', 'LOST'] }, escalatedAt: null,
        OR: [{ firstContactAt: null, nextFollowUpAt: { lt: new Date(now) } }, { nextFollowUpAt: { lt: new Date(now - DAY) } }],
      },
      include: { assignedTo: true },
      take: 200,
    });
    for (const lead of late) {
      const title = lead.firstContactAt ? `Follow-up missed: ${lead.name}` : `Nobody has met ${lead.name}`;
      await w.notify([lead.assignedToId, ...(await bosses(w, lead))], 'ALERT', title, `With ${lead.assignedTo.name}`, 'lead', lead.id);
      await w.tx.lead.update({ where: { id: lead.id }, data: { escalatedAt: new Date() } });
    }
  }

  private async lateSteps(w: Work, hours: number): Promise<void> {
    const late = await w.tx.bookingStep.findMany({
      where: { status: 'READY', escalatedAt: null, readyAt: { lt: new Date(Date.now() - hours * 3600000) }, code: { notIn: ['ALLOTMENT', 'FEEDBACK', 'APPROVAL'] }, booking: { status: 'ACTIVE', cancelAskedAt: null } },
      include: { booking: { include: { lead: true } } },
      take: 200,
    });
    for (const s of late) {
      const def = STEP_BY_CODE.get(s.code)!;
      const desk = def.roles[0] === 'SALES' ? [s.booking.salesId] : (await w.usersWithRole([def.roles[0]], s.booking.lead.branchId)).map((u) => u.id);
      const gm = (await w.usersWithRole(['GM'])).map((g) => g.id);
      await w.notify([...desk, ...gm], 'ALERT', `Late: ${def.label}, booking ${s.booking.number}`, `${s.booking.lead.name} has waited more than ${hours} hours`, 'booking', s.bookingId);
      await w.tx.bookingStep.update({ where: { id: s.id }, data: { escalatedAt: new Date() } });
    }
  }

  // ───────────── Dashboards ─────────────

  /** The few numbers each desk looks at first. Each one opens the list behind it. */
  async dashboard(user: AuthenticatedUser): Promise<Array<{ label: string; count: number; to: string }>> {
    const tiles: Array<Promise<{ label: string; count: number; to: string }>> = [];
    const tile = (label: string, to: string, count: Promise<number>) => tiles.push(count.then((n) => ({ label, count: n, to })));
    const { lead, booking, testDrive, payment, quotation, unmatchedReceipt } = this.prisma;
    const mine = leadScope(user);
    const open: Prisma.LeadWhereInput = { stage: { notIn: ['BOOKED', 'DELIVERED', 'LOST'] } };
    const drive = (label: string, ...status: TestDriveStatus[]) => tile(label, '#/drives', testDrive.count({ where: { lead: mine, status: { in: status } } }));
    const desk = (code: string) => tile(STEP_BY_CODE.get(code)!.label, '#/bookings', booking.count({ where: { status: 'ACTIVE', steps: { some: { code, status: 'READY' } } } }));

    if (user.role === 'RECEPTION') {
      tile('Enquiries today', '#/leads/view/today', lead.count({ where: { createdAt: { gte: startOfToday() } } }));
      tile('Not met yet', '#/leads/view/due', lead.count({ where: { ...open, firstContactAt: null } }));
    } else if (SALES_SIDE.includes(user.role)) {
      tile('Enquiries today', '#/leads/view/today', lead.count({ where: { AND: [mine, { createdAt: { gte: startOfToday() } }] } }));
      tile('To meet or follow up', '#/leads/view/due', lead.count({ where: { AND: [mine, open, { OR: [{ firstContactAt: null }, { nextFollowUpAt: { lte: endOfToday() } }] }] } }));
      drive('Test drives', 'REQUESTED', 'WAITLISTED', 'SCHEDULED', 'READY', 'OUT');
      tile('Quotations today', '#/quotations/view/today', quotation.count({ where: { lead: mine, createdAt: { gte: startOfToday() } } }));
      tile('Saved quotations', '#/quotations', quotation.count({ where: { AND: [{ lead: mine }, { lead: open }], status: { in: ['APPROVED', 'PENDING_APPROVAL'] } } }));
      tile('Running bookings', '#/bookings', booking.count({ where: { AND: [bookingScope(user), { status: 'ACTIVE' }] } }));
    } else if (user.role === 'TD_COORDINATOR') {
      drive('Get ready', 'REQUESTED', 'SCHEDULED');
      drive('Ready, waiting for customer', 'READY');
      drive('Out now', 'OUT');
      drive('No demo car', 'WAITLISTED');
    }
    if (['ACCOUNTS_MANAGER', 'CASHIER_MANAGER', 'GM', 'OWNER'].includes(user.role)) tile('Payments to confirm', '#/money', payment.count({ where: { status: 'RECEIVED' } }));
    if (user.role === 'ACCOUNTS_MANAGER') {
      tile('Refunds to pay', '#/money', booking.count({ where: { status: 'CANCELLED', refundDue: { gt: 0 }, refundedAt: null } }));
      tile('Unclaimed money', '#/money', unmatchedReceipt.count({ where: { resolvedAt: null } }));
      desk('INVOICE');
    }
    if (user.role === 'CASHIER_MANAGER') desk('FULL_PAYMENT');
    if (user.role === 'FINANCE_MANAGER') desk('LOAN');
    if (user.role === 'ACCESSORIES_MANAGER') ['ACCESSORY_ORDER', 'ACCESSORY_FIT'].forEach(desk);
    if (user.role === 'PDI_MANAGER') ['PDI', 'FINAL_CHECK'].forEach(desk);
    if (user.role === 'INSURANCE_EXEC') desk('INSURANCE');
    if (user.role === 'RTO_EXEC') desk('REGISTRATION');
    if (user.role === 'CRM_EXEC') {
      tile('Customers to ask', '#/checks', this.dueWhere(this.prisma).then((where) => lead.count({ where })));
      tile('Feedback calls', '#/bookings/view/delivered', booking.count({ where: { status: 'DELIVERED', steps: { some: { code: 'FEEDBACK', status: 'READY' } } } }));
    }
    return Promise.all(tiles);
  }

  /**
   * A salesperson's pipeline, from the first call through delivery.
   * Each count opens the list it came from. A salesperson sees only their customers.
   */
  async pipeline(user: AuthenticatedUser) {
    const mine = leadScope(user);
    const open: Prisma.LeadWhereInput = { stage: { notIn: ['BOOKED', 'DELIVERED', 'LOST'] } };
    const month = new Date(startOfToday());
    month.setDate(1);
    const { lead, testDrive, quotation, booking } = this.prisma;
    const count = (where: Prisma.LeadWhereInput) => lead.count({ where: { AND: [mine, where] } });
    const stage = (value: 'NEW' | 'CONTACTED' | 'TEST_DRIVEN' | 'QUOTED' | 'BOOKED' | 'DELIVERED' | 'LOST', label: string, to: string, next: string) =>
      count({ stage: value }).then((n) => ({ key: value, label, count: n, to, next }));

    const [stages, work, monthRows, firstCalls, due, drives, incomplete, papers] = await Promise.all([
      Promise.all([
        stage('NEW', 'New enquiry', '#/leads/view/new', 'Call the customer'),
        stage('CONTACTED', 'Spoken to', '#/leads/view/contacted', 'Show the car and book a test drive'),
        stage('TEST_DRIVEN', 'Test drive done', '#/leads/view/driven', 'Give the on-road quotation the same day'),
        stage('QUOTED', 'Quotation given', '#/leads/view/quoted', 'Follow up until they book or say no'),
        stage('BOOKED', 'Booked', '#/leads/view/booked', 'Papers, payment, then watch delivery'),
        stage('DELIVERED', 'Delivered', '#/leads/view/delivered', 'Car handed over'),
        stage('LOST', 'Lost', '#/leads/view/lost', 'Reason is written'),
      ]),
      Promise.all([
        count({ AND: [open, { firstContactAt: null }] }).then((n) => ({ label: 'Call first', count: n, to: '#/leads/view/first', next: 'First call is still open' })),
        count({ AND: [open, { nextFollowUpAt: { lte: endOfToday() } }] }).then((n) => ({ label: 'Follow up today', count: n, to: '#/leads/view/due', next: 'Next date is today or earlier' })),
        testDrive.count({ where: { lead: mine, status: { in: ['REQUESTED', 'WAITLISTED', 'SCHEDULED', 'READY', 'OUT'] } } }).then((n) => ({ label: 'Test drives open', count: n, to: '#/drives', next: 'Slot, waiting car, or a drive still out' })),
        quotation.count({ where: { lead: { AND: [mine, open] }, status: { in: ['APPROVED', 'PENDING_APPROVAL'] }, colour: NO_COLOUR } }).then((n) => ({ label: 'Colour not decided', count: n, to: '#/quotations/view/incomplete', next: 'Quotation is saved without a colour' })),
        count({ AND: [open, { oldCar: { not: null } }] }).then((n) => ({ label: 'Old car noted', count: n, to: '#/leads/view/exchange', next: 'Keep the old car separate from the new-car offer' })),
        count({ purchaseMode: 'LOAN', stage: { not: 'LOST' } }).then((n) => ({ label: 'Paying by loan', count: n, to: '#/leads/view/loan', next: 'Finance desk works the papers after booking' })),
        booking.count({ where: { AND: [bookingScope(user), { status: 'ACTIVE', unitId: null }] } }).then((n) => ({ label: 'Waiting for a car', count: n, to: '#/bookings/view/waiting', next: 'Booked, and no car allotted yet' })),
        booking.count({ where: { AND: [bookingScope(user), { status: 'ACTIVE', steps: { some: { code: { in: ['DOCUMENTS', 'BOOKING_PROOF'] }, status: 'READY' } } }] } }).then((n) => ({ label: 'Booking papers or payment', count: n, to: '#/bookings/view/sales', next: 'Customer documents or booking payment are due' })),
      ]),
      lead.findMany({
        where: { AND: [mine, { createdAt: { gte: month } }] },
        select: { firstContactAt: true, stage: true, testDrives: { where: { status: 'DONE' }, select: { id: true }, take: 1 }, quotations: { select: { id: true }, take: 1 }, bookings: { where: { status: { not: 'CANCELLED' } }, select: { status: true }, take: 1 } },
      }),
      lead.findMany({
        where: { AND: [mine, open, { firstContactAt: null }] },
        orderBy: { createdAt: 'asc' },
        take: 8,
        select: { id: true, name: true, mobile: true, model: true, stage: true, firstContactAt: true, nextFollowUpAt: true, assignedTo: { select: { name: true } } },
      }),
      lead.findMany({
        where: { AND: [mine, open, { firstContactAt: { not: null } }, { nextFollowUpAt: { lte: endOfToday() } }] },
        orderBy: { nextFollowUpAt: 'asc' },
        take: 8,
        select: { id: true, name: true, mobile: true, model: true, stage: true, firstContactAt: true, nextFollowUpAt: true, assignedTo: { select: { name: true } } },
      }),
      testDrive.findMany({
        where: { lead: { AND: [mine, open] }, status: { in: ['REQUESTED', 'WAITLISTED', 'SCHEDULED', 'READY', 'OUT'] } },
        orderBy: { createdAt: 'asc' },
        take: 8,
        select: { status: true, lead: { select: { id: true, name: true, mobile: true, model: true, stage: true, assignedTo: { select: { name: true } } } } },
      }),
      quotation.findMany({
        where: { lead: { AND: [mine, open] }, status: { in: ['APPROVED', 'PENDING_APPROVAL'] }, colour: NO_COLOUR },
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: { id: true, model: true, variant: true, lead: { select: { id: true, name: true, mobile: true, stage: true, assignedTo: { select: { name: true } } } } },
      }),
      booking.findMany({
        where: { AND: [bookingScope(user), { status: 'ACTIVE', steps: { some: { code: { in: ['DOCUMENTS', 'BOOKING_PROOF'] }, status: 'READY' } } }] },
        take: 8,
        select: { id: true, number: true, model: true, lead: { select: { id: true, name: true, mobile: true, stage: true, assignedTo: { select: { name: true } } } }, steps: { where: { code: { in: ['DOCUMENTS', 'BOOKING_PROOF'] }, status: 'READY' }, select: { code: true } } },
      }),
    ]);

    const next: Array<{ id: string; name: string; mobile: string; model: string; stage: string; why: string; to: string; owner: string; late: boolean }> = [];
    const add = (row: { id: string; name: string; mobile: string; model: string; stage: string; owner: string; why: string; to: string; late: boolean }) => {
      if (!next.some((x) => x.id === row.id)) next.push(row);
    };
    for (const row of firstCalls) add({ id: row.id, name: row.name, mobile: row.mobile, model: row.model, stage: row.stage, owner: row.assignedTo.name, why: 'First call is still open', to: `#/leads/${row.id}`, late: true });
    for (const row of due) {
      const late = !!row.nextFollowUpAt && row.nextFollowUpAt < startOfToday();
      add({ id: row.id, name: row.name, mobile: row.mobile, model: row.model, stage: row.stage, owner: row.assignedTo.name, why: late ? 'Follow-up was due before today' : 'Follow up today', to: `#/leads/${row.id}`, late });
    }
    for (const row of drives) add({ id: row.lead.id, name: row.lead.name, mobile: row.lead.mobile, model: row.lead.model, stage: row.lead.stage, owner: row.lead.assignedTo.name, why: row.status === 'OUT' ? 'Test drive is still out' : row.status === 'READY' ? 'Demo car is ready' : 'Test drive is not finished', to: '#/drives', late: false });
    for (const row of incomplete) add({ id: row.lead.id, name: row.lead.name, mobile: row.lead.mobile, model: `${row.model} ${row.variant}`, stage: row.lead.stage, owner: row.lead.assignedTo.name, why: 'Colour is not decided', to: `#/quotations/${row.id}`, late: false });
    for (const row of papers) add({ id: row.lead.id, name: row.lead.name, mobile: row.lead.mobile, model: row.model, stage: row.lead.stage, owner: row.lead.assignedTo.name, why: row.steps.some((s) => s.code === 'BOOKING_PROOF') ? `Booking ${row.number}: payment proof is due` : `Booking ${row.number}: customer papers are due`, to: `#/bookings/${row.id}`, late: false });

    const booked = (rows: typeof monthRows) => rows.filter((r) => r.bookings.some((b) => b.status === 'ACTIVE' || b.status === 'DELIVERED')).length;
    next.sort((a, b) => Number(b.late) - Number(a.late));
    return {
      stages,
      work,
      month: {
        enquiries: monthRows.length,
        contacted: monthRows.filter((r) => r.firstContactAt).length,
        driven: monthRows.filter((r) => r.testDrives.length).length,
        quoted: monthRows.filter((r) => r.quotations.length).length,
        booked: booked(monthRows),
        delivered: monthRows.filter((r) => r.stage === 'DELIVERED' || r.bookings.some((b) => b.status === 'DELIVERED')).length,
      },
      next: next.slice(0, 12),
    };
  }

  // ───────────── Reports ─────────────

  /** Follows the enquiries that arrived in the period, whatever happened to them later. */
  async report(user: AuthenticatedUser, range: RangeDto) {
    const from = new Date(`${range.from.slice(0, 10)}T00:00:00+05:30`);
    const to = new Date(new Date(`${range.to.slice(0, 10)}T00:00:00+05:30`).getTime() + DAY);
    const [rows, active, verified, stock] = await Promise.all([
      this.prisma.lead.findMany({
        where: { AND: [leadScope(user), { createdAt: { gte: from, lt: to } }] },
        select: {
          source: true, model: true, stage: true, createdAt: true, firstContactAt: true, assignedTo: { select: { name: true } },
          testDrives: { where: { status: 'DONE' }, select: { id: true }, take: 1 },
          quotations: { select: { id: true }, take: 1 },
          bookings: { select: { status: true } },
        },
      }),
      this.prisma.booking.findMany({ where: { AND: [bookingScope(user), { status: 'ACTIVE' }] }, select: { unitId: true, steps: { where: { status: 'READY' }, select: { code: true, readyAt: true } } } }),
      this.prisma.payment.aggregate({ where: { status: 'VERIFIED', decidedAt: { gte: from, lt: to }, booking: bookingScope(user) }, _sum: { amount: true } }),
      this.prisma.inventoryUnit.findMany({ where: { status: 'AVAILABLE' }, select: { stockDate: true } }),
    ]);

    type Row = (typeof rows)[number];
    const flags = (r: Row) => {
      const live = r.bookings.some((b) => b.status !== 'CANCELLED');
      return {
        enquiries: 1, met: +(r.firstContactAt !== null), drives: +(r.testDrives.length > 0), quoted: +(r.quotations.length > 0),
        booked: +live, delivered: +(r.stage === 'DELIVERED'), lost: +(r.stage === 'LOST'), quotedAndBooked: +(r.quotations.length > 0 && live), drivenAndBooked: +(r.testDrives.length > 0 && live),
      };
    };
    type Counts = ReturnType<typeof flags>;
    const group = (key: (r: Row) => string): Array<Counts & { name: string }> => {
      const map = new Map<string, Counts & { name: string }>();
      for (const r of rows) {
        const f = flags(r);
        const at = map.get(key(r));
        if (!at) map.set(key(r), { name: key(r), ...f });
        else for (const k of Object.keys(f) as Array<keyof Counts>) at[k] += f[k];
      }
      return [...map.values()].sort((a, b) => b.enquiries - a.enquiries);
    };
    const waits = rows.filter((r) => r.firstContactAt).map((r) => (r.firstContactAt!.getTime() - r.createdAt.getTime()) / 60000).sort((a, b) => a - b);
    const queue = new Map<string, { name: string; count: number; oldestHours: number }>();
    for (const step of active.flatMap((b) => b.steps)) {
      const name = STEP_BY_CODE.get(step.code)?.label ?? step.code;
      const at = queue.get(name) ?? { name, count: 0, oldestHours: 0 };
      at.count += 1;
      at.oldestHours = Math.max(at.oldestHours, step.readyAt ? Math.floor((Date.now() - step.readyAt.getTime()) / 3600000) : 0);
      queue.set(name, at);
    }
    const age = (d: Date) => Math.floor((Date.now() - d.getTime()) / DAY);
    return {
      total: group(() => 'All')[0] ?? null,
      bySales: group((r) => r.assignedTo.name),
      bySource: group((r) => r.source),
      byModel: group((r) => r.model),
      medianFirstContactMinutes: waits.length ? Math.round(waits[Math.floor(waits.length / 2)]) : null,
      moneyVerified: Number(verified._sum.amount ?? 0),
      activeBookings: active.length,
      waitingForCar: active.filter((b) => !b.unitId).length,
      queue: [...queue.values()].sort((a, b) => b.oldestHours - a.oldestHours),
      stockAge: [
        { name: '0 to 30 days', count: stock.filter((s) => age(s.stockDate) <= 30).length },
        { name: '31 to 60 days', count: stock.filter((s) => age(s.stockDate) > 30 && age(s.stockDate) <= 60).length },
        { name: '61 to 90 days', count: stock.filter((s) => age(s.stockDate) > 60 && age(s.stockDate) <= 90).length },
        { name: 'Over 90 days', count: stock.filter((s) => age(s.stockDate) > 90).length },
      ],
    };
  }
}
