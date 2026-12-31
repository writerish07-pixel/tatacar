import type { StepStatus } from '@prisma/client';
import { calculateQuote, type PriceLine } from './pricing.engine';
import { coatingLines, colourName, modelName, variantKey } from './pricing.columns';
import { resolveSteps, STEPS, STEP_BY_CODE, validateStepData, type StepFacts } from './steps.engine';

const lines: PriceLine[] = [
  { code: 'CONSUMER', label: 'Consumer', kind: 'DISCOUNT', amount: 20000, optional: true },
  { code: 'EXCHANGE', label: 'Exchange', kind: 'DISCOUNT', amount: 15000, optional: true },
  { code: 'ROAD_TAX', label: 'Road tax', kind: 'CHARGE', amount: 90000.5, optional: false },
  { code: 'WARRANTY', label: 'Extended warranty', kind: 'CHARGE', amount: 12000, optional: true },
];
const tcs = { enabled: true, threshold: 1000000, ratePercent: 1 };
const quote = (over: Partial<Parameters<typeof calculateQuote>[0]> = {}) =>
  calculateQuote({ exShowroom: 1100000, lines, chosenCodes: [], additionalDiscount: 0, accessories: [], tcs, ...over });

describe('quotation maths', () => {
  it('adds compulsory charges, and only the chosen discounts and options', () => {
    const r = quote({ chosenCodes: ['CONSUMER', 'WARRANTY'], additionalDiscount: 5000, accessories: [{ name: 'Mats', price: 2500 }] });
    expect(r.billingPrice).toBe(1075000);
    expect(r.tcs).toBe(10750);
    expect(r.carTotal).toBe(1187750.5);
    expect(r.total).toBe(1190250.5);
  });

  it('charges TCS only above the limit, on the full price', () => {
    expect(quote({ exShowroom: 1000000 }).tcs).toBe(0);
    expect(quote({ exShowroom: 1000001 }).tcs).toBe(10000.01);
    expect(quote({ tcs: { ...tcs, enabled: false } }).tcs).toBe(0);
  });

  it('refuses unknown lines, negative amounts and discounts above the price', () => {
    expect(() => quote({ chosenCodes: ['MADE_UP'] })).toThrow('not in the price list');
    expect(() => quote({ additionalDiscount: -1 })).toThrow('zero or more');
    expect(() => quote({ additionalDiscount: 1100000 })).toThrow('more than the price');
  });
});

describe('dealer price list columns', () => {
  it('writes models, colours and variants the same way everywhere', () => {
    expect(['PUNCH 2.0', 'Punch 2.0', 'HARRIER EV', 'ALL', 'Tiago NRG'].map(modelName)).toEqual(['Punch 2.0', 'Punch 2.0', 'Harrier EV', 'ALL', 'Tiago NRG']);
    expect(['PRISTIN_WHTE', 'PRISTINE WHITE', 'DAYTONA_GREY', 'PREWT_CRNBKH', 'SEAGRN_PREWT', 'Supernova Copper DT', 'EV_TEAL_BLUE'].map(colourName)).toEqual(['Pristine White', 'Pristine White', 'Daytona Grey', 'PREWT CRNBKH', 'SEAGRN PREWT', 'Supernova Copper DT', 'EV Teal Blue']);
    expect(variantKey('Nexon EV 3.0 - Pure+')).not.toBe(variantKey('Nexon EV 3.0 Pure'));
  });

  it('reads coatings from the settings text and skips lines without a price', () => {
    expect(coatingLines('Ceramic Coating: 25,000\n\nTeflon Coating = ₹15000\nWax').map((l) => [l.code, l.amount])).toEqual([['COATING:CERAMIC COATING', 25000], ['COATING:TEFLON COATING', 15000]]);
  });
});

describe('booking steps', () => {
  const facts: StepFacts = { loan: false, approved: true, proofGiven: true, carAllotted: true, fullyPaid: true, hasAccessories: true };

  it('lists every step after the ones it needs', () => {
    const seen = new Set<string>();
    for (const s of STEPS) {
      for (const n of s.needs) expect(seen).toContain(n);
      seen.add(s.code);
    }
  });

  it('goes papers, approval, payment proof, then car', () => {
    const none = { ...facts, approved: false, proofGiven: false, carAllotted: false, fullyPaid: false };
    const four = (s: Record<string, StepStatus>) => [s.DOCUMENTS, s.APPROVAL, s.BOOKING_PROOF, s.ALLOTMENT, s.ACCESSORY_ORDER];
    expect(four(resolveSteps({}, none))).toEqual(['READY', 'LOCKED', 'LOCKED', 'LOCKED', 'LOCKED']);
    expect(four(resolveSteps({ DOCUMENTS: 'DONE' }, none))).toEqual(['DONE', 'READY', 'LOCKED', 'LOCKED', 'LOCKED']);
    expect(four(resolveSteps({ DOCUMENTS: 'DONE' }, { ...none, approved: true }))).toEqual(['DONE', 'DONE', 'READY', 'LOCKED', 'READY']);
    const s = resolveSteps({ DOCUMENTS: 'DONE' }, { ...none, approved: true, proofGiven: true });
    expect(s.ALLOTMENT).toBe('READY');
    expect([s.PDI, s.INVOICE, s.DELIVERY]).toEqual(['LOCKED', 'LOCKED', 'LOCKED']);
  });

  it('skips the loan for own funds and requires it for a loan', () => {
    expect(resolveSteps({}, facts).LOAN).toBe('SKIPPED');
    const loan = resolveSteps({ DOCUMENTS: 'DONE', ACCESSORY_ORDER: 'DONE' }, { ...facts, loan: true });
    expect(loan.LOAN).toBe('READY');
    expect(loan.FULL_PAYMENT).toBe('LOCKED');
    expect(loan.NOC_FINANCE).toBe('LOCKED');
  });

  it('opens delivery only when every department has cleared the car', () => {
    const all = Object.fromEntries(STEPS.map((s) => [s.code, 'DONE' as StepStatus]));
    expect(resolveSteps({ ...all, DELIVERY: 'LOCKED' }, facts).DELIVERY).toBe('READY');
    for (const s of STEPS.filter((x) => x.code.startsWith('NOC_') && !x.loanOnly)) {
      expect(resolveSteps({ ...all, DELIVERY: 'LOCKED', [s.code]: 'READY' }, facts).DELIVERY).toBe('LOCKED');
    }
  });

  it('locks later work again when an earlier step is reopened', () => {
    const all = Object.fromEntries(STEPS.map((s) => [s.code, 'DONE' as StepStatus]));
    const s = resolveSteps({ ...all, PDI: 'READY' }, facts);
    expect([s.PDI, s.INVOICE, s.REGISTRATION, s.DELIVERY]).toEqual(['READY', 'LOCKED', 'LOCKED', 'LOCKED']);
    expect(s.DOCUMENTS).toBe('DONE');
  });

  it('checks the form of each step', () => {
    const docs = STEP_BY_CODE.get('DOCUMENTS')!;
    const good = { nameOnPapers: 'A', termsAccepted: true };
    expect(validateStepData(docs, good)).toBeNull();
    expect(validateStepData(docs, { ...good, pan: 'abc' })).toContain('PAN');
    expect(validateStepData(docs, { ...good, termsAccepted: false })).toContain('confirm');
  });
});
