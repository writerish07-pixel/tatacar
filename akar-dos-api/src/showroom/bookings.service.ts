import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { type Booking, Prisma, type StepStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PaginatedResult } from '../common/dto/pagination';
import type { AuthenticatedUser } from '../common/types';
import { carName } from './pricing.columns';
import { bookingScope, detailsFor, documentKindsFor, isBoss, leadScope } from './access';
import { DOCUMENT_FIELDS, DocumentsService, PROOF, type UploadedDoc } from './documents.service';
import { colourOf, NO_COLOUR } from './colours';
import { approvers, limitOf } from './seniors';
import type { AccessoriesDto, CreateBookingDto, DecisionDto, LinkReceiptDto, ListDto, PaymentDto, UnmatchedDto } from './dto';
import type { QuoteResult } from './pricing.engine';
import { SettingsService, type ShowroomSettings } from './settings.service';
import { cleanStepData, resolveSteps, STEP_BY_CODE, STEPS, type StepDef, validateStepData } from './steps.engine';
import { type Work, WorkService } from './work.service';

const same = (value: string) => ({ equals: value, mode: 'insensitive' as const });
const PAGE = 30;
const inr = (n: number): string => `₹${n.toLocaleString('en-IN')}`;
const add = (values: Array<Prisma.Decimal | number>): number =>
  values.reduce<number>((s, v) => s + Math.round(Number(v) * 100), 0) / 100;
export const listOf = (text: string): string[] => text.split(',').map((x) => x.trim()).filter(Boolean);
interface AccessoryLine { name: string; price: number }

/** Booking, money, car allotment, department steps, delivery and cancellation. */
@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly work: WorkService,
    private readonly settings: SettingsService,
    private readonly documents: DocumentsService,
  ) {}

  /**
   * Taken before anything that gives or frees a car, so two bookings can never
   * be offered the same chassis. Always take it before locking a booking.
   */
  async lockQueue(tx: Prisma.TransactionClient): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7002)`;
  }

  // ───────────── Reading ─────────────

  async list(user: AuthenticatedUser, query: ListDto) {
    const and: Prisma.BookingWhereInput[] = [bookingScope(user)];
    const q = query.q?.trim();
    if (q) {
      and.push({
        OR: [
          { lead: { name: { contains: q, mode: 'insensitive' } } },
          { lead: { mobile: { contains: q } } },
          { unit: { vin: { contains: q, mode: 'insensitive' } } },
          ...(/^\d{1,8}$/.test(q) ? [{ number: Number(q) }] : []),
        ],
      });
    }
    if (query.view === 'waiting') and.push({ status: 'ACTIVE', unitId: null });
    else if (query.view === 'sales') and.push({ status: 'ACTIVE', steps: { some: { code: { in: ['DOCUMENTS', 'BOOKING_PROOF'] }, status: 'READY' } } });
    else if (query.view === 'delivered') and.push({ status: 'DELIVERED' });
    else if (query.view === 'cancelled') and.push({ status: 'CANCELLED' });
    else if (query.view !== 'all' && !q) and.push({ status: 'ACTIVE' });
    const where = { AND: and };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.booking.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * PAGE,
        take: PAGE,
        include: {
          lead: { select: { name: true, mobile: true } },
          sales: { select: { name: true } },
          unit: { select: { vin: true } },
          payments: { where: { status: 'VERIFIED' }, select: { amount: true } },
          steps: { select: { code: true, status: true } },
        },
      }),
      this.prisma.booking.count({ where }),
    ]);
    const data = rows.map(({ payments, steps, ...b }) => ({
      ...b,
      total: add([b.carTotal, b.accessoryTotal]),
      paid: add(payments.map((p) => p.amount)),
      waitingOn: STEPS.filter((s) => steps.some((x) => x.code === s.code && x.status === 'READY')).map((s) => s.label),
    }));
    return PaginatedResult.of(data, total, query.page, PAGE);
  }

  async get(user: AuthenticatedUser, id: string) {
    const b = await this.prisma.booking.findFirst({
      where: { AND: [{ id }, bookingScope(user)] },
      include: {
        lead: { select: { id: true, name: true, mobile: true, altMobile: true, email: true, address: true, oldCar: true, details: true } },
        sales: { select: { id: true, name: true, teamLeaderId: true, teamLeader: { select: { name: true } } } },
        quotation: { select: { id: true, version: true, breakdown: true, finance: true, status: true, additionalDiscount: true } },
        unit: true,
        steps: true,
        payments: { orderBy: { createdAt: 'asc' }, include: { proof: { select: { id: true, mime: true } } } },
      },
    });
    if (!b) throw new NotFoundException('Booking not found');
    const settings = await this.settings.get();
    const steps = STEPS.map((def) => {
      const row = b.steps.find((s) => s.code === def.code);
      const data = { ...((row?.data as Record<string, unknown> | undefined) ?? {}) };
      // PAN is shown only to desks that need it for the papers.
      if (['ACCESSORIES_MANAGER', 'PDI_MANAGER', 'CRM_EXEC'].includes(user.role)) delete data.pan;
      return {
        code: def.code, label: def.label, roles: def.roles, needs: def.needs, auto: def.auto ?? false, fields: def.fields,
        status: row?.status ?? 'LOCKED', data, readyAt: row?.readyAt ?? null, doneAt: row?.doneAt ?? null, doneByName: row?.doneByName ?? null,
        mine: row?.status === 'READY' && b.status !== 'CANCELLED' && !b.cancelAskedAt && this.mayDo(user, def, b),
      };
    });
    const lead = { ...b.lead, details: detailsFor(user, b.lead.details) };
    const documents = documentKindsFor(user.role) === 'ALL'
      ? await this.prisma.customerDocument.findMany({ where: { leadId: b.leadId, paymentId: null }, orderBy: { createdAt: 'asc' }, select: DOCUMENT_FIELDS })
      : [];
    const total = add([b.carTotal, b.accessoryTotal]);
    const paid = add(b.payments.filter((p) => p.status === 'VERIFIED').map((p) => p.amount));
    const queuePlace =
      b.status === 'ACTIVE' && b.queuedAt && !b.unitId
        ? (await this.prisma.booking.count({
            where: {
              status: 'ACTIVE', unitId: null, queuedAt: { lt: b.queuedAt }, modelYear: b.modelYear,
              model: same(b.model), fuel: same(b.fuel), variant: same(b.variant), colour: same(b.colour),
            },
          })) + 1
        : null;
    return { ...b, lead, steps, documents, total, paid, balance: add([total, -paid]), queuePlace, settings };
  }

  private mayDo(user: AuthenticatedUser, def: StepDef, b: { salesId: string }): boolean {
    if (def.auto) return false;
    if (isBoss(user)) return true;
    if (user.role === 'SALES' && b.salesId !== user.id) return false;
    return def.roles.includes(user.role);
  }

  // ───────────── Booking ─────────────

  async create(user: AuthenticatedUser, dto: CreateBookingDto) {
    return this.work.run(user, async (w) => {
      const found = await w.tx.quotation.findFirst({ where: { id: dto.quotationId, lead: leadScope(user) } });
      if (!found) throw new NotFoundException('Quotation not found');
      await w.tx.$queryRaw`SELECT id FROM leads WHERE id = ${found.leadId} FOR UPDATE`;
      const q = await w.tx.quotation.findUniqueOrThrow({ where: { id: found.id }, include: { lead: true } });
      if (['BOOKED', 'DELIVERED', 'LOST'].includes(q.lead.stage)) throw new ConflictException(`This enquiry is already ${q.lead.stage.toLowerCase()}`);
      if (q.status !== 'APPROVED' && q.status !== 'PENDING_APPROVAL') throw new ConflictException('This is an old quotation. Use the latest one');
      if (q.validUntil.getTime() + 86400000 < Date.now()) throw new ConflictException('This quotation has expired. Make a new one');

      if (q.colour === NO_COLOUR && !dto.colour) throw new BadRequestException('Choose the colour first');
      const colour = q.colour === NO_COLOUR ? await colourOf(w.tx, q, dto.colour!) : q.colour;

      const breakdown = q.breakdown as unknown as QuoteResult;
      const booking = await w.tx.booking.create({
        data: {
          leadId: q.leadId, quotationId: q.id, salesId: q.lead.assignedToId,
          model: q.model, fuel: q.fuel, variant: q.variant, colour, modelYear: q.modelYear,
          purchaseMode: dto.purchaseMode,
          promisedDate: dto.promisedDate ? new Date(dto.promisedDate) : null,
          deliveryPlace: dto.deliveryPlace?.trim() || null,
          instructions: dto.instructions?.trim() || null,
          carTotal: breakdown.carTotal,
          accessoryTotal: breakdown.accessoryTotal,
          accessories: breakdown.accessories as unknown as Prisma.InputJsonValue,
        },
      });
      await w.tx.lead.update({
        where: { id: q.leadId },
        data: { stage: 'BOOKED', purchaseMode: dto.purchaseMode, nextFollowUpAt: null, ...(q.lead.claimedAt && !q.lead.claimClosedAt ? { claimClosedAt: new Date() } : {}) },
      });
      await w.finish(['FIRST_CONTACT', 'FOLLOW_UP', 'MAKE_QUOTATION'], q.leadId);
      await w.leadLog(q.leadId, 'BOOKED', `Booking ${booking.number}, ${inr(Number(q.total))}`);
      await w.record('booking.created', 'booking', booking.id, { number: booking.number, total: Number(q.total), purchaseMode: dto.purchaseMode });
      await this.refresh(w, booking.id);
      return { id: booking.id, number: booking.number };
    });
  }

  private async locked(w: Work, user: AuthenticatedUser, id: string): Promise<Booking> {
    await w.tx.$queryRaw`SELECT id FROM bookings WHERE id = ${id} FOR UPDATE`;
    const b = await w.tx.booking.findFirst({ where: { AND: [{ id }, bookingScope(user)] } });
    if (!b) throw new NotFoundException('Booking not found');
    return b;
  }

  private active(b: Booking): void {
    if (b.status !== 'ACTIVE') throw new ConflictException(`This booking is ${b.status.toLowerCase()}`);
    if (b.cancelAskedAt) throw new ConflictException('A cancellation request is waiting for a decision');
  }

  /** Works out which steps are open now, and tells the people whose turn it is. */
  private async refresh(w: Work, id: string): Promise<void> {
    const b = await w.tx.booking.findUniqueOrThrow({ where: { id }, include: { steps: true, payments: true, lead: true, quotation: true } });
    const settings = await this.settings.get(w.tx);
    const current = Object.fromEntries(b.steps.map((s) => [s.code, s.status])) as Record<string, StepStatus>;
    const total = add([b.carTotal, b.accessoryTotal]);
    let paid = add(b.payments.filter((p) => p.status === 'VERIFIED').map((p) => p.amount));
    if (settings.deliverOnBankOrder && b.purchaseMode === 'LOAN' && current.LOAN === 'DONE') {
      const loan = Number((b.steps.find((s) => s.code === 'LOAN')?.data as { loanAmount?: number } | undefined)?.loanAmount ?? 0);
      const loanPaid = add(b.payments.filter((p) => p.status === 'VERIFIED' && p.mode === 'LOAN').map((p) => p.amount));
      paid = add([paid, Math.max(0, loan - loanPaid)]);
    }
    const next = resolveSteps(current, {
      loan: b.purchaseMode === 'LOAN',
      approved: b.quotation.status === 'APPROVED',
      proofGiven: b.payments.some((p) => p.status !== 'REJECTED'),
      carAllotted: b.unitId !== null,
      fullyPaid: paid >= total,
      hasAccessories: (b.accessories as unknown as AccessoryLine[]).length > 0,
    });

    for (const def of STEPS) {
      const status = next[def.code];
      if (current[def.code] === status) continue;
      const stamp = { status, readyAt: status === 'READY' ? new Date() : null, escalatedAt: null, ...(status === 'DONE' && def.auto ? { doneAt: new Date(), doneByName: 'System' } : {}) };
      await w.tx.bookingStep.upsert({ where: { bookingId_code: { bookingId: id, code: def.code } }, update: stamp, create: { bookingId: id, code: def.code, ...stamp } });
      if (def.code === 'APPROVAL') {
        if (status !== 'READY') await w.finish('APPROVE_QUOTE', b.quotationId, status === 'LOCKED' ? 'CANCELLED' : 'COMPLETED');
        else {
          const extra = Number(b.quotation.additionalDiscount);
          await w.assign(await approvers(w, b.lead, extra, b.quotation.createdById, b.quotation.limits), {
            type: 'APPROVE_QUOTE', title: `Approve ${inr(extra)} extra discount`, description: `Booking ${b.number}, ${b.lead.name}, ${carName(b)}. By ${b.quotation.createdByName}`,
            entityType: 'quotation', entityId: b.quotationId, priority: 'HIGH',
          });
        }
      } else if (status !== 'READY') {
        await w.finish(def.code, id, status === 'LOCKED' ? 'CANCELLED' : 'COMPLETED');
      } else if (def.roles.length > 0) {
        const people = def.roles[0] === 'SALES' ? [b.salesId] : (await w.usersWithRole([def.roles[0]], b.lead.branchId)).map((u) => u.id);
        await w.assign(people, {
          type: def.code,
          title: def.code === 'BOOKING_PROOF' ? `Upload the booking payment proof: ${b.lead.name}` : def.code === 'FULL_PAYMENT' ? `Collect the balance from ${b.lead.name}` : `${def.label}: ${b.lead.name}`,
          description: `Booking ${b.number}, ${carName(b)}`,
          entityType: 'booking', entityId: id,
          dueAt: def.code === 'FEEDBACK' ? new Date(Date.now() + 3 * 86400000) : null,
        });
      }
    }
  }

  async setAccessories(user: AuthenticatedUser, id: string, dto: AccessoriesDto) {
    return this.work.run(user, async (w) => {
      const b = await this.locked(w, user, id);
      this.active(b);
      const step = await w.tx.bookingStep.findUnique({ where: { bookingId_code: { bookingId: id, code: 'ACCESSORY_ORDER' } } });
      if (step?.status !== 'READY') throw new ConflictException('The accessory list is closed. A manager can reopen that step');
      const ids = [...new Set(dto.accessoryIds)];
      const items = await w.tx.accessory.findMany({ where: { id: { in: ids }, active: true }, orderBy: { name: 'asc' } });
      if (items.length !== ids.length) throw new BadRequestException('An accessory is no longer in the list');
      // Items quoted earlier keep the price the customer was given.
      const quoted = new Map((b.accessories as unknown as AccessoryLine[]).map((a) => [a.name, a.price]));
      const lines = items.map((a) => ({ name: a.name, price: quoted.get(a.name) ?? Number(a.price) }));
      const accessoryTotal = add(lines.map((l) => l.price));
      const received = await w.tx.payment.findMany({ where: { bookingId: id, status: { not: 'REJECTED' } }, select: { amount: true } });
      if (add(received.map((p) => p.amount)) > add([b.carTotal, accessoryTotal])) throw new BadRequestException('The customer has already paid more than the new total');
      await w.tx.booking.update({ where: { id }, data: { accessories: lines, accessoryTotal } });
      await w.record('booking.accessories', 'booking', id, { lines, accessoryTotal });
      return { accessoryTotal };
    });
  }

  async completeStep(user: AuthenticatedUser, id: string, code: string, raw: Record<string, unknown>) {
    const def = STEP_BY_CODE.get(code);
    if (!def) throw new NotFoundException('Step not found');
    return this.work.run(user, async (w) => {
      const b = await this.locked(w, user, id);
      if (!(b.status === 'DELIVERED' && code === 'FEEDBACK')) this.active(b);
      if (!this.mayDo(user, def, b)) throw new ForbiddenException('This step belongs to another department');
      const step = await w.tx.bookingStep.findUnique({ where: { bookingId_code: { bookingId: id, code } } });
      if (step?.status !== 'READY') throw new ConflictException(step?.status === 'DONE' ? 'This step is already done' : 'Earlier steps are not finished yet');
      const data = cleanStepData(def, raw);
      const problem = validateStepData(def, data) ?? (await this.stepRule(w, b, code, data));
      if (problem) throw new BadRequestException(problem);

      await w.tx.bookingStep.update({ where: { id: step.id }, data: { status: 'DONE', data, doneAt: new Date(), doneByName: user.name } });
      await w.finish(code, id);
      await w.record('booking.step_done', 'booking', id, { code });
      if (code === 'DELIVERY') {
        await w.tx.booking.update({ where: { id }, data: { status: 'DELIVERED', deliveredAt: new Date() } });
        await w.tx.inventoryUnit.update({ where: { id: b.unitId! }, data: { status: 'DELIVERED' } });
        await w.tx.lead.update({ where: { id: b.leadId }, data: { stage: 'DELIVERED' } });
        await w.leadLog(b.leadId, 'DELIVERED', `To ${String(data.receivedBy)}`);
        await w.notify([b.salesId], 'INFO', `Delivered: booking ${b.number}`, `${carName(b)}`, 'booking', id);
      }
      if (code === 'FEEDBACK' && Number(data.score) <= 3) {
        const gm = await w.usersWithRole(['GM']);
        await w.notify(gm.map((g) => g.id), 'ALERT', `Low customer score: ${String(data.score)} of 5`, String(data.remark), 'booking', id);
      }
      await this.refresh(w, id);
      return { id };
    });
  }

  private async stepRule(w: Work, b: Booking, code: string, data: Record<string, string | number | boolean>): Promise<string | null> {
    const settings = await this.settings.get(w.tx);
    if (code === 'DOCUMENTS') {
      const have = await w.tx.customerDocument.findMany({ where: { leadId: b.leadId }, select: { kind: true } });
      const missing = listOf(settings.bookingDocuments).filter((k) => !have.some((h) => h.kind.toLowerCase() === k.toLowerCase()));
      if (missing.length > 0) return `Upload first: ${missing.join(', ')}`;
    }
    if (code === 'DOCUMENTS' && Number(b.carTotal) > settings.panAbove && !data.pan) return `PAN is compulsory above ${inr(settings.panAbove)}`;
    if (code === 'LOAN' && Number(data.loanAmount) > add([b.carTotal, b.accessoryTotal])) return 'The loan is more than the price of the car';
    if (code === 'FEEDBACK' && ![1, 2, 3, 4, 5].includes(Number(data.score))) return 'Score must be 1 to 5';
    return null;
  }

  async reopenStep(user: AuthenticatedUser, id: string, code: string, reason: string) {
    const def = STEP_BY_CODE.get(code);
    if (!def || def.auto) throw new BadRequestException('This step cannot be reopened');
    return this.work.run(user, async (w) => {
      const b = await this.locked(w, user, id);
      this.active(b);
      const changed = await w.tx.bookingStep.updateMany({ where: { bookingId: id, code, status: 'DONE' }, data: { status: 'LOCKED', doneAt: null, doneByName: null } });
      if (changed.count === 0) throw new ConflictException('Only a finished step can be reopened');
      await w.record('booking.step_reopened', 'booking', id, { code }, reason);
      await this.refresh(w, id);
      return { id };
    });
  }

  // ───────────── Car allotment ─────────────

  /** Oldest matching car to the booking whose money was verified first. */
  async allotWaiting(w: Work): Promise<number> {
    await this.lockQueue(w.tx);
    const waiting = await w.tx.booking.findMany({
      where: { status: 'ACTIVE', unitId: null, queuedAt: { not: null }, cancelAskedAt: null },
      orderBy: [{ queuedAt: 'asc' }, { number: 'asc' }],
      include: { lead: true },
    });
    let given = 0;
    for (const b of waiting) {
      const unit = await w.tx.inventoryUnit.findFirst({
        where: { status: 'AVAILABLE', model: same(b.model), fuel: same(b.fuel), variant: same(b.variant), colour: same(b.colour), modelYear: b.modelYear },
        orderBy: [{ stockDate: 'asc' }, { createdAt: 'asc' }],
      });
      if (!unit) continue;
      await w.tx.inventoryUnit.update({ where: { id: unit.id }, data: { status: 'ALLOCATED' } });
      await w.tx.booking.update({ where: { id: b.id }, data: { unitId: unit.id, allocatedAt: new Date() } });
      await w.leadLog(b.leadId, 'CAR_ALLOTTED', unit.vin);
      await w.record('booking.car_allotted', 'booking', b.id, { vin: unit.vin });
      await w.notify([b.salesId], 'INFO', `Car allotted to ${b.lead.name}`, `${carName(b)}, ${b.colour}`, 'booking', b.id);
      await this.refresh(w, b.id);
      given += 1;
    }
    return given;
  }

  async changeColour(user: AuthenticatedUser, id: string, wanted: string) {
    return this.work.run(user, async (w) => {
      await this.lockQueue(w.tx);
      const b = await this.locked(w, user, id);
      this.active(b);
      const pdi = await w.tx.bookingStep.findUnique({ where: { bookingId_code: { bookingId: id, code: 'PDI' } } });
      if (pdi?.status === 'DONE') throw new ConflictException('The car is already inspected. A manager must reopen the inspection first');
      const colour = await colourOf(w.tx, b, wanted);
      await w.tx.booking.update({ where: { id }, data: { colour, unitId: null, allocatedAt: null } });
      if (b.unitId) await w.tx.inventoryUnit.update({ where: { id: b.unitId }, data: { status: 'AVAILABLE' } });
      await w.leadLog(b.leadId, 'COLOUR', `${b.colour} to ${colour}`);
      await w.record('booking.colour', 'booking', id, { from: b.colour, to: colour });
      await this.refresh(w, id);
      await this.allotWaiting(w);
      return { id };
    });
  }

  // ───────────── Money ─────────────

  private async receive(w: Work, b: Booking, dto: PaymentDto, settings: ShowroomSettings) {
    const approval = await w.tx.bookingStep.findUnique({ where: { bookingId_code: { bookingId: b.id, code: 'APPROVAL' } } });
    if (approval?.status !== 'DONE') throw new ConflictException('Papers and price approval come before the payment');
    const reference = dto.reference?.trim() || null;
    if (dto.mode !== 'CASH' && !reference) throw new BadRequestException('Enter the reference number');
    const live = await w.tx.payment.findMany({ where: { bookingId: b.id, status: { not: 'REJECTED' } } });
    const balance = add([b.carTotal, b.accessoryTotal, ...live.map((p) => -Number(p.amount))]);
    if (dto.amount > balance) throw new BadRequestException(`Only ${inr(balance)} is left to pay`);
    if (dto.mode === 'CASH') {
      const cash = add([dto.amount, ...live.filter((p) => p.mode === 'CASH').map((p) => p.amount)]);
      if (cash >= settings.cashLimit) throw new BadRequestException(`Cash for one booking must stay below ${inr(settings.cashLimit)}. Take the rest by bank, UPI or card`);
    } else if (await w.tx.payment.findFirst({ where: { mode: dto.mode, status: { not: 'REJECTED' }, reference: same(reference!) } })) {
      throw new ConflictException('This reference number is already used on another receipt');
    }
    const p = await w.tx.payment.create({
      data: { bookingId: b.id, amount: dto.amount, mode: dto.mode, reference, receivedById: w.actor.id, receivedByName: w.actor.name },
    });
    await w.record('payment.received', 'payment', p.id, { bookingId: b.id, amount: dto.amount, mode: dto.mode });
    const accounts = await w.usersWithRole(['ACCOUNTS_MANAGER']);
    await w.assign(accounts.map((a) => a.id), {
      type: 'VERIFY_PAYMENT', title: `Verify ${inr(dto.amount)} by ${dto.mode === 'UPI' ? 'UPI' : dto.mode.toLowerCase()}`, description: `Receipt ${p.receiptNo}, booking ${b.number}${reference ? `, ref ${reference}` : ''}`,
      entityType: 'payment', entityId: p.id, priority: 'HIGH',
    });
    await this.refresh(w, b.id);
    return p;
  }

  async addPayment(user: AuthenticatedUser, id: string, dto: PaymentDto) {
    return this.work.run(user, async (w) => {
      const b = await this.locked(w, user, id);
      this.active(b);
      const p = await this.receive(w, b, dto, await this.settings.get(w.tx));
      return { id: p.id, receiptNo: p.receiptNo };
    });
  }

  /** The salesperson's payment proof: the receipt and its photo are saved together or not at all. */
  async addProof(user: AuthenticatedUser, id: string, dto: PaymentDto, file: UploadedDoc | undefined) {
    return this.work.run(user, async (w) => {
      const b = await this.locked(w, user, id);
      this.active(b);
      const p = await this.receive(w, b, dto, await this.settings.get(w.tx));
      await this.documents.save(w, b.leadId, PROOF, file, p.id);
      return { id: p.id, receiptNo: p.receiptNo };
    });
  }

  /** Extra discount above the salesperson's limit, decided after the papers are in. */
  async decideQuote(user: AuthenticatedUser, quotationId: string, dto: DecisionDto) {
    return this.work.run(user, async (w) => {
      const found = await w.tx.booking.findFirst({ where: { quotationId, status: 'ACTIVE', lead: leadScope(user) } });
      if (!found) throw new ConflictException('This quotation has not been sent for approval');
      const b = await this.locked(w, user, found.id);
      this.active(b);
      const q = await w.tx.quotation.findUniqueOrThrow({ where: { id: quotationId } });
      if (q.status !== 'PENDING_APPROVAL') throw new ConflictException('This quotation has already been decided');
      const step = await w.tx.bookingStep.findUnique({ where: { bookingId_code: { bookingId: b.id, code: 'APPROVAL' } } });
      if (step?.status !== 'READY') throw new ConflictException('The customer papers are not complete yet');
      if (q.createdById === user.id && !isBoss(user)) throw new ForbiddenException('Someone else must approve your own request');
      const me = await w.tx.user.findUniqueOrThrow({ where: { id: user.id } });
      if (limitOf(me, q.limits) < Number(q.additionalDiscount)) throw new ForbiddenException('This discount is above your limit');
      if (!dto.approve && !dto.note?.trim()) throw new BadRequestException('Give a reason for refusing');

      const word = dto.approve ? 'approved' : 'refused';
      await w.tx.quotation.update({ where: { id: quotationId }, data: { status: dto.approve ? 'APPROVED' : 'REJECTED', decidedByName: user.name, decisionNote: dto.note ?? null } });
      await w.leadLog(b.leadId, 'QUOTATION', `Discount ${word}${dto.note ? `. ${dto.note}` : ''}`);
      await w.record(`quotation.${word}`, 'quotation', quotationId, {}, dto.note);
      await w.notify([q.createdById, b.salesId], 'APPROVAL', `Discount ${word}: booking ${b.number}`, dto.note ?? '', dto.approve ? 'booking' : 'lead', dto.approve ? b.id : b.leadId);
      if (dto.approve) {
        await this.refresh(w, b.id);
        return { id: quotationId };
      }
      // No money has been taken yet, so the salesperson simply quotes again. The papers stay with the customer.
      await w.finish('APPROVE_QUOTE', quotationId);
      await w.finish(STEPS.map((s) => s.code), b.id, 'CANCELLED');
      await w.tx.bookingStep.updateMany({ where: { bookingId: b.id, status: 'READY' }, data: { status: 'LOCKED', readyAt: null } });
      await w.tx.booking.update({ where: { id: b.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: `Discount refused: ${dto.note}`, refundDue: 0 } });
      await w.tx.lead.update({ where: { id: b.leadId }, data: { stage: 'QUOTED', nextFollowUpAt: new Date() } });
      await w.assign([b.salesId], { type: 'MAKE_QUOTATION', title: 'Discount refused: make a new quotation', description: dto.note, entityType: 'lead', entityId: b.leadId, priority: 'HIGH' });
      return { id: quotationId };
    });
  }

  async decidePayment(user: AuthenticatedUser, paymentId: string, dto: DecisionDto) {
    return this.work.run(user, async (w) => {
      await this.lockQueue(w.tx);
      const p0 = await w.tx.payment.findUnique({ where: { id: paymentId } });
      if (!p0) throw new NotFoundException('Receipt not found');
      const b = await this.locked(w, user, p0.bookingId);
      const p = await w.tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      if (p.status !== 'RECEIVED') throw new ConflictException('This receipt has already been decided');
      if (p.receivedById === user.id) throw new ForbiddenException('The person who took the money cannot verify it');
      if (!dto.approve && !dto.note?.trim()) throw new BadRequestException('Give a reason');
      await w.tx.payment.update({
        where: { id: paymentId },
        data: { status: dto.approve ? 'VERIFIED' : 'REJECTED', decidedByName: user.name, decidedAt: new Date(), rejectReason: dto.approve ? null : dto.note },
      });
      await w.finish('VERIFY_PAYMENT', paymentId);
      await w.record(dto.approve ? 'payment.verified' : 'payment.rejected', 'payment', paymentId, { amount: Number(p.amount) }, dto.note);
      const word = dto.approve ? 'verified' : 'rejected';
      await w.notify([p.receivedById, b.salesId], dto.approve ? 'INFO' : 'ALERT', `${inr(Number(p.amount))} ${word}, booking ${b.number}`, dto.note ?? '', 'booking', b.id);
      if (!dto.approve && b.status === 'ACTIVE') await this.refresh(w, b.id);
      if (dto.approve && b.status === 'ACTIVE') {
        // The first verified money fixes the customer's place in the queue.
        if (!b.queuedAt) await w.tx.booking.update({ where: { id: b.id }, data: { queuedAt: new Date() } });
        await this.refresh(w, b.id);
        await this.allotWaiting(w);
        const after = await w.tx.booking.findUniqueOrThrow({ where: { id: b.id } });
        if (!b.queuedAt && !after.unitId) {
          await w.notify([b.salesId], 'INFO', `Booking ${b.number} is on the waiting list`, `No ${carName(b)} in ${b.colour} is free now`, 'booking', b.id);
        }
      }
      return { id: paymentId };
    });
  }

  async money() {
    const [pending, refunds, unmatched] = await Promise.all([
      this.prisma.payment.findMany({
        where: { status: 'RECEIVED' }, orderBy: { createdAt: 'asc' },
        include: { proof: { select: { id: true, mime: true } }, booking: { select: { id: true, number: true, lead: { select: { name: true, mobile: true } } } } },
      }),
      this.prisma.booking.findMany({
        where: { status: 'CANCELLED', refundDue: { gt: 0 }, refundedAt: null }, orderBy: { cancelledAt: 'asc' },
        select: { id: true, number: true, refundDue: true, cancelReason: true, lead: { select: { name: true, mobile: true } } },
      }),
      this.prisma.unmatchedReceipt.findMany({ where: { resolvedAt: null }, orderBy: { receivedOn: 'asc' } }),
    ]);
    const suggested = await Promise.all(
      unmatched.map(async (u) => ({
        ...u,
        maybe: u.mobile || u.payerName
          ? await this.prisma.lead.findMany({
              where: { OR: [...(u.mobile ? [{ mobile: u.mobile }, { altMobile: u.mobile }] : []), ...(u.payerName ? [{ name: same(u.payerName) }] : [])] },
              take: 3,
              select: { id: true, number: true, name: true, stage: true, assignedTo: { select: { name: true } }, bookings: { where: { status: 'ACTIVE' }, select: { id: true, number: true } } },
            })
          : [],
      })),
    );
    return { pending, refunds, unmatched: suggested };
  }

  async addUnmatched(user: AuthenticatedUser, dto: UnmatchedDto) {
    return this.work.run(user, async (w) => {
      const reference = dto.reference.trim();
      if (await w.tx.payment.findFirst({ where: { reference: same(reference), status: { not: 'REJECTED' } } })) throw new ConflictException('This reference is already receipted on a booking');
      if (await w.tx.unmatchedReceipt.findFirst({ where: { reference: same(reference) } })) throw new ConflictException('This reference is already in the list');
      const row = await w.tx.unmatchedReceipt.create({ data: { ...dto, reference, receivedOn: new Date(dto.receivedOn) } });
      await w.record('receipt.unmatched', 'unmatched_receipt', row.id, { amount: dto.amount });
      const lead = dto.mobile ? await w.tx.lead.findFirst({ where: { OR: [{ mobile: dto.mobile }, { altMobile: dto.mobile }] }, orderBy: { createdAt: 'desc' }, include: { assignedTo: true, bookings: { where: { status: 'ACTIVE' } } } }) : null;
      if (lead && lead.bookings.length === 0) {
        const gm = await w.usersWithRole(['GM']);
        await w.notify(gm.map((g) => g.id), 'ALERT', `Money received but no booking: ${lead.name}`, `${inr(dto.amount)}. Salesperson: ${lead.assignedTo.name}`, 'lead', lead.id);
      }
      return { id: row.id };
    });
  }

  async resolveUnmatched(user: AuthenticatedUser, id: string, dto: LinkReceiptDto) {
    if (!dto.bookingId && !dto.note?.trim()) throw new BadRequestException('Choose a booking, or write what this money was');
    return this.work.run(user, async (w) => {
      await w.tx.$queryRaw`SELECT id FROM unmatched_receipts WHERE id = ${id} FOR UPDATE`;
      const row = await w.tx.unmatchedReceipt.findUnique({ where: { id } });
      if (!row || row.resolvedAt) throw new ConflictException('This entry is already settled');
      if (dto.bookingId) {
        const b = await this.locked(w, user, dto.bookingId);
        this.active(b);
        await this.receive(w, b, { amount: Number(row.amount), mode: row.mode, reference: row.reference }, await this.settings.get(w.tx));
      }
      await w.tx.unmatchedReceipt.update({ where: { id }, data: { resolvedAt: new Date(), resolvedNote: dto.note ?? `Linked by ${user.name}` } });
      await w.record('receipt.resolved', 'unmatched_receipt', id, { bookingId: dto.bookingId ?? null }, dto.note);
      return { id };
    });
  }

  // ───────────── Cancellation ─────────────

  async askCancel(user: AuthenticatedUser, id: string, reason: string) {
    return this.work.run(user, async (w) => {
      const b = await this.locked(w, user, id);
      this.active(b);
      await w.tx.booking.update({ where: { id }, data: { cancelAskedAt: new Date(), cancelReason: reason } });
      const lead = await w.tx.lead.findUniqueOrThrow({ where: { id: b.leadId } });
      await w.record('booking.cancel_asked', 'booking', id, {}, reason);
      const people = await w.usersWithRole(['GM', lead.vehicleType === 'EV' ? 'EV_MANAGER' : 'PV_MANAGER']);
      await w.assign(people.map((p) => p.id), {
        type: 'APPROVE_CANCEL', title: `Cancel booking ${b.number}?`, description: `${lead.name}. ${reason}. Asked by ${user.name}`, entityType: 'booking', entityId: id, priority: 'HIGH',
      });
      return { id };
    });
  }

  async decideCancel(user: AuthenticatedUser, id: string, dto: DecisionDto) {
    return this.work.run(user, async (w) => {
      await this.lockQueue(w.tx);
      const b = await this.locked(w, user, id);
      if (b.status !== 'ACTIVE' || !b.cancelAskedAt) throw new ConflictException('There is no cancellation request to decide');
      const lead = await w.tx.lead.findUniqueOrThrow({ where: { id: b.leadId } });
      if (!dto.approve) {
        await w.tx.booking.update({ where: { id }, data: { cancelAskedAt: null, cancelReason: null } });
        await w.finish('APPROVE_CANCEL', id);
        await w.record('booking.cancel_refused', 'booking', id, {}, dto.note);
        await w.notify([b.salesId], 'APPROVAL', `Booking ${b.number} stays`, dto.note ?? 'The cancellation was refused', 'booking', id);
        await this.allotWaiting(w);
        return { id };
      }
      const invoiced = await w.tx.bookingStep.findFirst({ where: { bookingId: id, code: 'INVOICE', status: 'DONE' } });
      if (invoiced && !isBoss(user)) throw new ForbiddenException('The invoice is already made. Only the GM can cancel now');
      const payments = await w.tx.payment.findMany({ where: { bookingId: id } });
      if (payments.some((p) => p.status === 'RECEIVED')) throw new ConflictException('Accounts must first verify or reject the pending receipts');
      const settings = await this.settings.get(w.tx);
      const paid = add(payments.filter((p) => p.status === 'VERIFIED').map((p) => p.amount));
      const refundDue = Math.max(0, add([paid, -settings.cancellationCharge]));

      await w.tx.booking.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date(), unitId: null, refundDue } });
      if (b.unitId) await w.tx.inventoryUnit.update({ where: { id: b.unitId }, data: { status: 'AVAILABLE' } });
      await w.tx.bookingStep.updateMany({ where: { bookingId: id, status: 'READY' }, data: { status: 'LOCKED', readyAt: null } });
      await w.finish('APPROVE_CANCEL', id);
      await w.finish(STEPS.map((s) => s.code), id, 'CANCELLED');
      await w.finish('APPROVE_QUOTE', b.quotationId, 'CANCELLED');
      await w.tx.lead.update({ where: { id: b.leadId }, data: { stage: 'LOST', lostReason: `Booking cancelled: ${b.cancelReason ?? ''}` } });
      await w.leadLog(b.leadId, 'CANCELLED', b.cancelReason ?? undefined);
      await w.record('booking.cancelled', 'booking', id, { refundDue, freedUnit: b.unitId }, b.cancelReason ?? undefined);
      if (refundDue > 0) {
        const accounts = await w.usersWithRole(['ACCOUNTS_MANAGER']);
        await w.assign(accounts.map((a) => a.id), {
          type: 'REFUND', title: `Refund ${inr(refundDue)} to ${lead.name}`, description: `Booking ${b.number} was cancelled`, entityType: 'refund', entityId: id, priority: 'HIGH',
        });
      }
      await w.notify([b.salesId], 'APPROVAL', `Booking ${b.number} cancelled`, dto.note ?? '', 'booking', id);
      await this.allotWaiting(w);
      return { id, refundDue };
    });
  }

  async refund(user: AuthenticatedUser, id: string, reference: string) {
    return this.work.run(user, async (w) => {
      const done = await w.tx.booking.updateMany({
        where: { id, status: 'CANCELLED', refundDue: { gt: 0 }, refundedAt: null },
        data: { refundRef: reference.trim(), refundedAt: new Date() },
      });
      if (done.count === 0) throw new ConflictException('No refund is due on this booking');
      await w.finish('REFUND', id);
      await w.record('booking.refunded', 'booking', id, { reference });
      return { id };
    });
  }

}
