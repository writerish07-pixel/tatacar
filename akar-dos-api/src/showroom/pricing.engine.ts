/**
 * Quotation maths. Pure: no database, no dates. Works in paise so that totals
 * never drift by fractions of a rupee.
 */
export type LineKind = 'DISCOUNT' | 'CHARGE';

/**
 * Where a line belongs. Lines without a group are plain: a discount or an
 * optional charge counts when chosen, any other charge always counts.
 */
export type LineGroup = 'EXCHANGE' | 'LOYALTY' | 'CORPORATE' | 'RTO' | 'RTO_EXTRA' | 'INSURANCE' | 'ADDON' | 'WARRANTY' | 'COATING';

/** A scheme discount or on-road charge taken from the dealer's price list. */
export interface PriceLine {
  code: string;
  label: string;
  kind: LineKind;
  amount: number;
  /** Optional lines count only when chosen. Discounts are always optional. */
  optional: boolean;
  group?: LineGroup;
  /** Codes of which one must be chosen before this line can be. */
  needs?: string[];
  /** Codes that cannot be given together with this one. */
  not?: string[];
  /** Last day (IST) on which this offer may be given, for example of an exchange carnival. */
  until?: string;
  /** Last day of the scheme letter the line came from. Tata continues it until the next letter. */
  ends?: string;
}

/** Groups in which only one line may be chosen. */
const ONE_OF: Partial<Record<LineGroup, string>> = {
  EXCHANGE: 'exchange or scrap offer', LOYALTY: 'loyalty offer', CORPORATE: 'corporate offer', RTO: 'type of registration', WARRANTY: 'extended warranty', COATING: 'coating',
};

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
  /** The second discount the salesperson types in. Approved together with the first. */
  sss?: number;
  accessories: Array<{ name: string; price: number }>;
  tcs: TcsRule;
}

export interface QuoteLine {
  label: string;
  amount: number;
  group?: LineGroup;
}

export interface QuoteResult {
  exShowroom: number;
  discounts: QuoteLine[];
  additionalDiscount: number;
  sss: number;
  /** Price of the car after every discount. */
  billingPrice: number;
  tcs: number;
  charges: QuoteLine[];
  /** Null when the price list has no insurance for the car. */
  insuranceBy: 'DEALER' | 'CUSTOMER' | null;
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

function checkChoices(lines: PriceLine[], codes: string[]): Set<string> {
  const byCode = new Map(lines.map((l) => [l.code, l]));
  const unknown = codes.find((c) => !byCode.has(c));
  if (unknown) throw new PricingError(`"${unknown}" is not in the price list for this car`);
  const chosen = new Set(codes);
  for (const code of chosen) {
    const line = byCode.get(code)!;
    if (line.needs && !line.needs.some((n) => chosen.has(n))) {
      const names = line.needs.map((n) => byCode.get(n)?.label ?? n).join(' or ');
      throw new PricingError(`${line.label} is given only with ${names}`);
    }
    const against = line.not?.find((n) => chosen.has(n));
    if (against) throw new PricingError(`${line.label} cannot be given together with ${byCode.get(against)!.label}`);
  }
  for (const [group, name] of Object.entries(ONE_OF)) {
    if ([...chosen].filter((c) => byCode.get(c)!.group === group).length > 1) throw new PricingError(`Choose only one ${name}`);
  }
  if (lines.some((l) => l.group === 'RTO') && ![...chosen].some((c) => byCode.get(c)!.group === 'RTO')) {
    throw new PricingError('Choose the type of registration');
  }
  return chosen;
}

export function calculateQuote(input: QuoteInput): QuoteResult {
  const chosen = checkChoices(input.lines, input.chosenCodes);
  const discounts = input.lines.filter((l) => l.kind === 'DISCOUNT' && chosen.has(l.code));
  const charges = input.lines.filter((l) => l.kind === 'CHARGE' && (!l.optional || chosen.has(l.code)));

  const ex = paise(input.exShowroom);
  const additional = paise(input.additionalDiscount);
  const sss = paise(input.sss ?? 0);
  const billing = ex - sum(discounts.map((l) => paise(l.amount))) - additional - sss;
  if (billing <= 0) {
    throw new PricingError('Discounts are more than the price of the car');
  }

  const { tcs: rule } = input;
  const tcs = rule.enabled && billing > paise(rule.threshold) ? Math.round((billing * rule.ratePercent) / 100) : 0;
  const carTotal = billing + tcs + sum(charges.map((l) => paise(l.amount)));
  const accessoryTotal = sum(input.accessories.map((a) => paise(a.price)));
  const line = ({ label, amount, group }: PriceLine): QuoteLine => ({ label, amount, ...(group ? { group } : {}) });
  const insurance = input.lines.find((l) => l.group === 'INSURANCE');

  return {
    exShowroom: rupees(ex),
    discounts: discounts.map(line),
    additionalDiscount: rupees(additional),
    sss: rupees(sss),
    billingPrice: rupees(billing),
    tcs: rupees(tcs),
    charges: charges.map(line),
    insuranceBy: insurance ? (chosen.has(insurance.code) ? 'DEALER' : 'CUSTOMER') : null,
    carTotal: rupees(carTotal),
    accessories: input.accessories,
    accessoryTotal: rupees(accessoryTotal),
    total: rupees(carTotal + accessoryTotal),
  };
}
