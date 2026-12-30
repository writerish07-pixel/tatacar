/**
 * Quotation maths. Pure: no database, no dates. Works in paise so that totals
 * never drift by fractions of a rupee.
 */
export type LineKind = 'DISCOUNT' | 'CHARGE';

/** A scheme discount or on-road charge taken from the dealer's price list. */
export interface PriceLine {
  code: string;
  label: string;
  kind: LineKind;
  amount: number;
  /** Optional lines count only when chosen. Discounts are always optional. */
  optional: boolean;
}

export interface TcsRule {
  enabled: boolean;
  threshold: number;
  ratePercent: number;
}

export interface QuoteInput {
  exShowroom: number;
  lines: PriceLine[];
  chosenCodes: string[];
  additionalDiscount: number;
  accessories: Array<{ name: string; price: number }>;
  tcs: TcsRule;
}

export interface QuoteResult {
  exShowroom: number;
  discounts: Array<{ label: string; amount: number }>;
  additionalDiscount: number;
  /** Price of the car after every discount. */
  billingPrice: number;
  tcs: number;
  charges: Array<{ label: string; amount: number }>;
  carTotal: number;
  accessories: Array<{ name: string; price: number }>;
  accessoryTotal: number;
  total: number;
}

export class PricingError extends Error {}

const paise = (rupees: number): number => {
  if (!Number.isFinite(rupees) || rupees < 0) {
    throw new PricingError('Amounts must be zero or more');
  }
  return Math.round(rupees * 100);
};
const rupees = (p: number): number => p / 100;
const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

export function calculateQuote(input: QuoteInput): QuoteResult {
  const known = new Set(input.lines.map((l) => l.code));
  const unknown = input.chosenCodes.find((c) => !known.has(c));
  if (unknown) {
    throw new PricingError(`"${unknown}" is not in the price list for this car`);
  }
  const chosen = new Set(input.chosenCodes);
  const discounts = input.lines.filter((l) => l.kind === 'DISCOUNT' && chosen.has(l.code));
  const charges = input.lines.filter((l) => l.kind === 'CHARGE' && (!l.optional || chosen.has(l.code)));

  const ex = paise(input.exShowroom);
  const additional = paise(input.additionalDiscount);
  const billing = ex - sum(discounts.map((l) => paise(l.amount))) - additional;
  if (billing <= 0) {
    throw new PricingError('Discounts are more than the price of the car');
  }

  const { tcs: rule } = input;
  const tcs = rule.enabled && billing > paise(rule.threshold) ? Math.round((billing * rule.ratePercent) / 100) : 0;
  const carTotal = billing + tcs + sum(charges.map((l) => paise(l.amount)));
  const accessoryTotal = sum(input.accessories.map((a) => paise(a.price)));

  return {
    exShowroom: rupees(ex),
    discounts: discounts.map(({ label, amount }) => ({ label, amount })),
    additionalDiscount: rupees(additional),
    billingPrice: rupees(billing),
    tcs: rupees(tcs),
    charges: charges.map(({ label, amount }) => ({ label, amount })),
    carTotal: rupees(carTotal),
    accessories: input.accessories,
    accessoryTotal: rupees(accessoryTotal),
    total: rupees(carTotal + accessoryTotal),
  };
}
