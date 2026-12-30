import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedUser } from '../common/types';
import { documentKindsFor, leadScope } from './access';
import { type Work, WorkService } from './work.service';

export interface UploadedDoc { buffer: Buffer; size: number }
export const PROOF = 'Payment proof';
export const MAX_FILE = 8 * 1024 * 1024;
const MAX_PER_CUSTOMER = 40;

/** Everything about a document except the file itself. */
export const DOCUMENT_FIELDS = { id: true, kind: true, mime: true, size: true, paymentId: true, uploadedById: true, uploadedByName: true, createdAt: true } satisfies Prisma.CustomerDocumentSelect;

/** Trusts the bytes, never the file name or the type the browser claims. */
export function detectType(b: Buffer): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly work: WorkService,
  ) {}

  async save(w: Work, leadId: string, kind: string, file: UploadedDoc | undefined, paymentId?: string): Promise<{ id: string }> {
    if (!file?.buffer?.length) throw new BadRequestException('Take a photo or choose a file');
    const mime = detectType(file.buffer);
    if (!mime) throw new BadRequestException('Only photos (JPG, PNG, WEBP) and PDF files are accepted');
    if ((await w.tx.customerDocument.count({ where: { leadId } })) >= MAX_PER_CUSTOMER) throw new BadRequestException('Too many files for this customer');
    const doc = await w.tx.customerDocument.create({
      data: { leadId, kind, mime, size: file.buffer.length, content: new Uint8Array(file.buffer), paymentId: paymentId ?? null, uploadedById: w.actor.id, uploadedByName: w.actor.name },
      select: { id: true },
    });
    await w.leadLog(leadId, 'DOCUMENT', `${kind} added`);
    await w.record('document.added', 'document', doc.id, { leadId, kind, mime });
    return doc;
  }

  async upload(user: AuthenticatedUser, leadId: string, kind: string, file: UploadedDoc | undefined) {
    if (kind === PROOF) throw new BadRequestException('Add payment proof from the booking');
    return this.work.run(user, async (w) => {
      const lead = await w.tx.lead.findFirst({ where: { AND: [{ id: leadId }, leadScope(user)] } });
      if (!lead) throw new NotFoundException('Enquiry not found');
      if (lead.stage === 'LOST') throw new ConflictException('This enquiry is closed');
      return this.save(w, leadId, kind.trim(), file);
    });
  }

  async read(user: AuthenticatedUser, id: string): Promise<{ mime: string; content: Buffer }> {
    const allowed = documentKindsFor(user.role);
    const doc = await this.prisma.customerDocument.findFirst({
      where: { id, lead: leadScope(user), ...(allowed === 'PROOF' ? { kind: PROOF } : {}) },
    });
    if (!doc || allowed === 'NONE') throw new NotFoundException('File not found');
    await this.prisma.auditLog.create({ data: { event: 'document.viewed', entityType: 'document', entityId: id, actorId: user.id, newValue: { leadId: doc.leadId, kind: doc.kind } } });
    return { mime: doc.mime, content: Buffer.from(doc.content) };
  }

  async remove(user: AuthenticatedUser, id: string) {
    return this.work.run(user, async (w) => {
      const doc = await w.tx.customerDocument.findFirst({ where: { id, lead: leadScope(user) }, select: DOCUMENT_FIELDS_WITH_LEAD });
      if (!doc) throw new NotFoundException('File not found');
      if (doc.paymentId) throw new ForbiddenException('Payment proof cannot be removed');
      const booking = await w.tx.booking.findFirst({ where: { leadId: doc.leadId, status: { not: 'CANCELLED' } } });
      if (booking) {
        await w.tx.$queryRaw`SELECT id FROM bookings WHERE id = ${booking.id} FOR UPDATE`;
        const step = await w.tx.bookingStep.findUnique({ where: { bookingId_code: { bookingId: booking.id, code: 'DOCUMENTS' } } });
        if (step?.status === 'DONE') throw new ConflictException('The papers are already submitted. A manager can reopen that step');
      }
      await w.tx.customerDocument.delete({ where: { id } });
      await w.leadLog(doc.leadId, 'DOCUMENT', `${doc.kind} removed`);
      await w.record('document.removed', 'document', id, { leadId: doc.leadId, kind: doc.kind });
      return { id };
    });
  }
}

const DOCUMENT_FIELDS_WITH_LEAD = { ...DOCUMENT_FIELDS, leadId: true } satisfies Prisma.CustomerDocumentSelect;
