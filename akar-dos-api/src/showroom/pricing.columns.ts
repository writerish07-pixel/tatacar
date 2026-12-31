import type { PriceLine } from './pricing.engine';

/** The dealer's own price list columns, and what each one means in a quotation. */
type Column = Omit<PriceLine, 'amount'> & { names: string[] };

const discount = (code: string, label: string, names: string[], more: Partial<PriceLine> = {}): Column => ({ code: `DISCOUNT:${code}`, label, kind: 'DISCOUNT', optional: true, names, ...more });
const charge = (code: string, label: string, names: string[], more: Partial<PriceLine> = {}): Column => ({ code, label, kind: 'CHARGE', optional: true, names, ...more });
const addOn = (code: string, label: string, names: string[]) => charge(`ADDON:${code}`, label, names, { group: 'ADDON', needs: ['INSURANCE'] });

export const EXCHANGE = 'DISCOUNT:EXCHANGE';
export const SCRAP = 'DISCOUNT:EXCHANGE SCRAP';
export const RTO_SCRAP = 'RTO:SCRAP';
/** Certificate of Deposit from the scrapping yard, when the dealer arranges it. */
export const COD = 'RTO:COD';
export const TRC = 'FIXED:TRC';

export const PRICE_COLUMNS: Column[] = [
  discount('CONSUMER', 'Consumer offer', ['consumer', 'consumerdiscount']),
  discount('INTERVENTION', 'Intervention', ['intervention']),
  discount('EXCHANGE', 'Exchange bonus', ['exchange'], { group: 'EXCHANGE' }),
  discount('ADDITIONAL EXCHANGE', 'Additional exchange bonus', ['additionalexchange'], { needs: [EXCHANGE] }),
  discount('EXCHANGE SCRAP', 'Exchange with scrap', ['exchangescrap'], { group: 'EXCHANGE' }),
  discount('ADDITIONAL EXCHANGE SCRAP', 'Additional scrap bonus', ['additionalexchangescrap'], { needs: [SCRAP] }),
  discount('ICE TO EV', 'Loyalty, petrol or diesel to EV', ['icetoev'], { group: 'LOYALTY' }),
  discount('EV TO EV', 'Loyalty, EV to EV', ['evtoev'], { group: 'LOYALTY' }),
  discount('CORPORATE TOP 10', 'Corporate, top 10', ['corporatetop10'], { group: 'CORPORATE' }),
  discount('CORPORATE TOP 20', 'Corporate, top 20', ['corporatetop20'], { group: 'CORPORATE' }),
  discount('MSME', 'MSME', ['msme'], { group: 'CORPORATE' }),
  discount('SOLAR', 'Solar', ['solar', 'soler'], { group: 'CORPORATE' }),
  discount('GRID', 'Grid', ['grid']),
  discount('RAS SUPPORT', 'RAS support', ['rassupport']),
  discount('RAS EXCHANGE/SCRAP', 'RAS exchange or scrap', ['rasexchangescrap'], { needs: [EXCHANGE, SCRAP] }),
  charge('RTO:NORMAL', 'Registration and road tax', ['rto', 'rtototal'], { group: 'RTO' }),
  charge('RTO:BH', 'Registration, BH series', ['bhrto', 'bhseries'], { group: 'RTO' }),
  charge(RTO_SCRAP, 'Registration with scrap certificate', ['scraprto'], { group: 'RTO' }),
  charge(COD, 'Scrap certificate arranged by us (COD)', ['cod'], { group: 'RTO_EXTRA', needs: [RTO_SCRAP] }),
  charge(TRC, 'Temporary registration (TRC)', ['trc'], { optional: false }),
  charge('INSURANCE', 'Insurance', ['insurance', 'ins', 'insamt'], { group: 'INSURANCE' }),
  addOn('RSA', 'Roadside assistance', ['rsa']),
  addOn('KEY', 'Key replacement', ['keyreplacement']),
  addOn('ENGINE', 'Engine protection', ['engineprotection']),
  addOn('RTI', 'Return to invoice', ['rti']),
  addOn('TYRE', 'Tyre and alloy cover', ['tyreandalloycover', 'tyrealloycover']),
  addOn('CONSUMABLES', 'Consumables', ['consumables']),
  addOn('BELONGINGS', 'Personal belongings', ['personalbelongings']),
  addOn('BATTERY', 'Battery protection', ['batteryprotection']),
  charge('WARRANTY:1', 'Extended warranty, 1 year', ['ew1year', 'ewprice1yr'], { group: 'WARRANTY' }),
  charge('WARRANTY:2', 'Extended warranty, 2 years', ['ew2year', 'ew2years'], { group: 'WARRANTY' }),
  charge('WARRANTY:3', 'Extended warranty, 3 years', ['ew3year', 'ew3years'], { group: 'WARRANTY' }),
  charge('KIT', 'Accessories kit', ['accessorieskit', 'accessories', 'accessorieskitsierrajubileekit']),
  charge('FIXED:FASTAG', 'FASTag', ['fastag', 'fasttag'], { optional: false }),
];

const NAMES: Record<string, string> = {
  PRISTINWHTE: 'Pristine White', PRISTINEWHITE: 'Pristine White', CALGARYWHTE: 'Calgary White', ORCWHITE: 'Orcus White', FROSTWHITE: 'Frost White',
  CARBNBLK: 'Carbon Black', CARBNBK: 'Carbon Black', CARBONBLACK: 'Carbon Black', OBERONBLK: 'Oberon Black', STEALTHBLK: 'Stealth Black',
  METEORBRONZ: 'Meteor Bronze', NITROCRIMSN: 'Nitro Crimson', GRSLANDBEIG: 'Grassland Beige', SEAWDGREEN: 'Seaweed Green', SPRNOVACOPR: 'Supernova Copper',
  CRETVEOCEAN: 'Creative Ocean', CREATIVEOCEANDT: 'Creative Ocean DT', PRISTINWHTEDT: 'Pristine White DT', INTENSITEALDT: 'Intensi-Teal DT',
};
const WORDS = new Set('ARIZONA ASH BLUE CLOUDY GREY DAYTONA DOWNTOWN RED DUNE GLOW EMBER EV TEAL FEARLESS PURPLE FLAME GREEN LUNAR SLATE OPERA ROYALE ROYAL PURE POLAR WHITE TORNADO GOLD COSMIC BLACK OCEAN COORG CLOUDS CHILL LIME PRISTINE DT'.split(' '));
/** Tata's short colour codes that are certain get their full name; the rest only lose the underscore. The list and the stock then agree. */
export function colourName(raw: string): string {
  const known = NAMES[raw.toUpperCase().replace(/[^A-Z0-9]/g, '')];
  if (known) return known;
  const words = raw.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  // Two-tone codes such as PREWT_CRNBKH stay in capitals.
  const code = raw.includes('_') && raw === raw.toUpperCase() && !words.split(' ').every((w) => WORDS.has(w));
  return code ? words : words.split(' ').map((w) => (/^(dt|ev)$/i.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join(' ');
}

/** PUNCH 2.0, Punch 2.0 and Punch are one model. */
export const modelName = (raw: string): string => (raw.trim().toUpperCase() === 'ALL' ? 'ALL' : raw.trim().replace(/\s+\d\.\d$/, '').replace(/\s+/g, ' ').split(' ').map((w) => (/^(ev|cng|amt|dca)$/i.test(w) ? w.toUpperCase() : /^[A-Z]{4,}$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w)).join(' '));

/** The dealer's sheets write PETROL/ETHANOL, PETROL/CNG and PURE EV. */
export function fuelName(raw: string): string {
  const f = raw.trim();
  if (/cng/i.test(f)) return 'CNG';
  if (/diesel/i.test(f)) return 'Diesel';
  if (/electric|\bev\b/i.test(f)) return 'Electric';
  if (/petrol/i.test(f)) return 'Petrol';
  return f;
}
/** For a sheet without a fuel column and a car without a price. Empty when it is not certain. */
export function fuelFrom(variant: string, engine: string): string {
  if (/\bEV\b/i.test(variant)) return 'Electric';
  if (/CNG/i.test(variant)) return 'CNG';
  if (/^(1\.5CR|463544)/i.test(engine)) return 'Diesel';
  return /^(REVTRN|477MPFI|1\.[25]TGDI)/i.test(engine) ? 'Petrol' : '';
}
/** Nexon EV 3.0, electric, is the electric Nexon. */
export const carModel = (raw: string, fuel: string): string => modelName(modelName(raw).replace(fuel === 'Electric' ? /\s+EV(\s+Ziptron)?$/i : fuel === 'CNG' ? /\s+CNG$/i : /$^/, ''));

/** SIERRA PURE AT 1.5D is Sierra Pure AT 1.5D. Short codes such as DK and ACFC stay as they are. */
export const variantName = (raw: string): string => raw.replace(/\b(SIERRA|SAFARI|HARRIER|NEXON|PUNCH|TIAGO|TIGOR|ALTROZ|CURVV|AERIS|SMART|PURE|CREATIVE|ADVENTURE|ACCOMPLISHED|FEARLESS|EMPOWERED)\b/g, (w) => w[0] + w.slice(1).toLowerCase());

/** Compares variants without spaces and signs; + matters (Pure and Pure+). */
export const variantKey = (raw: string): string => raw.toLowerCase().replace(/[^a-z0-9+]/g, '');

/** "Ceramic Coating: 25000", one on each line. */
export function coatingLines(setting: string): PriceLine[] {
  return setting.split('\n').flatMap((row) => {
    const m = /^\s*(.+?)\s*[:=]\s*₹?\s*([\d,]+(?:\.\d+)?)\s*$/.exec(row);
    return m && Number(m[2].replace(/,/g, '')) > 0 ? [{ code: `COATING:${m[1].toUpperCase()}`, label: m[1], kind: 'CHARGE' as const, amount: Number(m[2].replace(/,/g, '')), optional: true, group: 'COATING' as const }] : [];
  });
}

/** Variants in the price list often start with the model already: Safari Pure, not Safari Safari Pure. */
export const carName = (c: { model: string; variant: string }): string => (c.variant.toLowerCase().startsWith(c.model.toLowerCase().split(' ')[0]) ? c.variant : `${c.model} ${c.variant}`);
