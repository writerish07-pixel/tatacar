import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

/** Everything the dealer may change without a developer. */
export const DEFAULT_SETTINGS = {
  companyName: 'AKAR Motors',
  companyAddress: '',
  companyPhone: '',
  companyGstin: '',
  bankDetails: '',
  quotationTerms: 'Price and taxes on the day of delivery apply.',
  quotationValidDays: 7,
  /** Income-tax Act 2025, s.394: confirm the base with the dealer's CA. */
  tcsEnabled: true,
  tcsThreshold: 1000000,
  tcsRatePercent: 1,
  /** Cash of 2 lakh or more for one deal is not allowed. */
  cashLimit: 200000,
  /** PAN is compulsory for a car above this price. */
  panAbove: 500000,
  cancellationCharge: 0,
  /** Papers that must be uploaded before a booking moves on, separated by commas. */
  bookingDocuments: 'PAN card, Address proof, Customer photo',
  /** Off: a car waits until the bank's money is verified. */
  deliverOnBankOrder: false,
  firstContactMinutes: 30,
  stepReminderHours: 24,
  testDriveMinutes: 60,
  customerCheckDays: 14,
};
export type ShowroomSettings = typeof DEFAULT_SETTINGS;

const KEY = 'showroom.settings';

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(tx: Prisma.TransactionClient = this.prisma): Promise<ShowroomSettings> {
    const row = await tx.configSetting.findUnique({ where: { key: KEY } });
    return { ...DEFAULT_SETTINGS, ...((row?.value as Partial<ShowroomSettings> | undefined) ?? {}) };
  }

  async update(actorId: string, patch: Record<string, unknown>): Promise<ShowroomSettings> {
    const before = await this.get();
    for (const [key, value] of Object.entries(patch)) {
      const current = (DEFAULT_SETTINGS as Record<string, unknown>)[key];
      if (current === undefined) throw new BadRequestException(`Unknown setting: ${key}`);
      if (typeof value !== typeof current || (typeof value === 'number' && !(value >= 0))) {
        throw new BadRequestException(`${key} is not valid`);
      }
      if (typeof value === 'string' && value.length > 2000) throw new BadRequestException(`${key} is too long`);
    }
    const value = { ...before, ...patch } as ShowroomSettings;
    await this.prisma.configSetting.upsert({ where: { key: KEY }, update: { value }, create: { key: KEY, value } });
    await this.audit.record({ entityType: 'settings', event: 'settings.updated', actorId, oldValue: before, newValue: value });
    return value;
  }
}
