import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

const BOOKING_TERMS = [
  'Prices are current ex-showroom prices. The buyer pays the price prevailing on the day of invoicing.',
  'Accessories, insurance, registration, taxes and other levies are extra as applicable.',
  'Prices are for current specifications and can change without notice.',
  'The sale is complete only when the price and all charges are fully paid.',
  'Payment is by cheque, online transfer or demand draft in favour of the dealership.',
  'Finance is at the sole discretion of the financier.',
  'Finance and insurance come from third parties and the dealership is only a facilitator. The customer should deal directly with them for their terms.',
  'The delivery date depends on papers and payment reaching us in time, and on causes outside our control.',
  'Accepting an advance shows only an intention to sell. It is not a contract of sale.',
  'Disputes are referred to arbitration under the law of the country.',
  'Only the courts of the place where the dealership is located have jurisdiction.',
  'The company is not liable for delay caused by shortage of material, strike, riot, accident, breakdown, government policy, natural events or anything beyond its control.',
  'The seller has a general lien on the goods for all money due from the buyer.',
  'GST as applicable.',
  'Advances paid to us are our own liability. Tata Motors Passenger Vehicles Limited is not responsible for refund of the advance or for delivery, as we deal with them on a principal to principal basis.',
].join('\n');

/** Everything the dealer may change without a developer. */
export const DEFAULT_SETTINGS = {
  companyName: 'Akar Fourwheel Pvt Ltd',
  companyAddress: '',
  companyPhone: '',
  companyEmail: '',
  companyGstin: '',
  companyPan: '',
  companyState: 'Rajasthan (08)',
  /** Other showrooms, one on each line. */
  companyBranches: '',
  bankDetails: '',
  quotationTerms: [
    'Price and statutory levies on the day of delivery apply.',
    'Price includes GST. Registration and insurance are charged as actual.',
    'Model, variant and price can change without notice.',
    'Offers depend on Tata Motors schemes and on the papers they need.',
    'Loan and insurance are at the discretion of the bank and the insurer.',
  ].join('\n'),
  bookingTerms: BOOKING_TERMS,
  proformaTerms: [
    'This is a proforma invoice for the loan or for information. It is not a tax invoice.',
    'The tax invoice is made at delivery, at the price and taxes of that day.',
    'Registration and insurance are charged as actual.',
    'Payments only to the bank account given here.',
  ].join('\n'),
  /** Banks whose loans the showroom arranges, one on each line. */
  loanBanks: ['Axis Bank', 'Bandhan Bank', 'Bank of Baroda', 'Bank of India', 'Canara Bank', 'Central Bank of India', 'Federal Bank', 'HDFC Bank', 'ICICI Bank', 'IDBI Bank', 'IDFC First Bank', 'IndusInd Bank', 'Kotak Mahindra Bank', 'Punjab National Bank', 'RBL Bank', 'State Bank of India', 'UCO Bank', 'Union Bank of India', 'Yes Bank'].join('\n'),
  /** Name and price, one on each line. */
  coatings: 'Ceramic Coating: 25000\nTeflon Coating: 15000',
  /** Temporary registration has a column in the price list but was never charged. */
  chargeTrc: false,
  /** GST inside the car price, shown on the proforma invoice. */
  gstPercent: 18,
  gstEvPercent: 5,
  gstHighPercent: 40,
  gstHighModels: 'Harrier, Safari, Sierra, Curvv',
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

/** Names used in the "Dealer details" sheet. */
export const SETTING_NAMES: Record<string, keyof ShowroomSettings> = {
  'dealer name': 'companyName', address: 'companyAddress', 'other showrooms': 'companyBranches', phone: 'companyPhone', email: 'companyEmail',
  'gst number': 'companyGstin', pan: 'companyPan', state: 'companyState', 'bank details': 'bankDetails',
  'quotation terms': 'quotationTerms', 'booking terms': 'bookingTerms', 'proforma terms': 'proformaTerms',
};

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
      if (typeof value === 'string' && value.length > 6000) throw new BadRequestException(`${key} is too long`);
    }
    const value = { ...before, ...patch } as ShowroomSettings;
    await this.prisma.configSetting.upsert({ where: { key: KEY }, update: { value }, create: { key: KEY, value } });
    await this.audit.record({ entityType: 'settings', event: 'settings.updated', actorId, oldValue: before, newValue: value });
    return value;
  }
}
