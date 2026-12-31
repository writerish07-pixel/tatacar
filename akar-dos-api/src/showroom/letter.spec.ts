import { madeUpLetter } from '../../test/letter-fixture';
import { assign, type Car, clarify, closeness, schemeLines, wanted } from './letter.match';
import { LetterError, readLetter } from './letter.reader';
import { calculateQuote } from './pricing.engine';

const at = (s: string) => new Date(s);
const pages = (rows: string[][], from = '2030-04-01', to = '2030-04-30', till = '2030-04-15') => madeUpLetter({ model: 'Zeta', year: 2030, from: at(from), to: at(to), till: at(till), rows });
const ROWS = [
  ['Zeta', 'Zeta Petrol Manual|(Smart+, Pure+ PS)', '1,000', '2,000', '3,000', '4,000', '500', '700', '0', '7,700'],
  ['', 'Remaining All PLs of Zeta|Petrol (except Creative)', '1,000', '0', '3,000', '4,000', '0', '0', '6,000', '7,000'],
  ['', 'Diesel DK PLs', '0', '100', '0', '0', '500', '700', '900', '1,700'],
  ['', 'Diesel Legend PLs', '0', '100', '0', '0', '500', '700', '900', '1,999'],
];
const car = (variant: string, fuel = 'Petrol'): Car => ({ model: 'Zeta', fuel, variant });

describe('Scheme letter', () => {
  const letter = readLetter(pages(ROWS));

  it('reads dates, joined cells, wrapped words and amounts', () => {
    expect(letter).toMatchObject({ kind: 'PV', from: '2030-04-01', to: '2030-04-30', region: 'Z9', year: 2030 });
    expect(letter.rows.map((r) => [r.model, r.cars, r.max])).toEqual([
      ['Zeta', 'Zeta Petrol Manual (Smart+, Pure+ PS)', 7700], ['Zeta', 'Remaining All PLs of Zeta Petrol (except Creative)', 7000], ['Zeta', 'Diesel DK PLs', 1700], ['Zeta', 'Diesel Legend PLs', 1999],
    ]);
    expect(letter.rows[0].amounts).toContainEqual({ code: 'DISCOUNT:ADDITIONAL EXCHANGE SCRAP', label: 'Additional scrap bonus', amount: 700, until: '2030-04-15' });
    expect(letter.offers).toEqual([{ code: 'DISCOUNT:SSS TATA GROUP', label: 'SSS Tata Group (Power of 12)', model: 'Zeta', fuel: 'All', amount: 5000 }]);
  });

  it('checks each line against its own Max offer and learns what cannot be combined', () => {
    // 1,000 with 6,000 loyalty is 7,000; with the scrap offer as well it would be 11,000.
    expect(letter.rows.map((r) => [r.addsUp, r.onlyOne])).toEqual([[true, false], [true, true], [true, false], [false, false]]);
  });

  it('puts the end of a carnival in the right year', () => {
    expect(readLetter(pages(ROWS, '2030-12-20', '2031-01-05', '2030-12-28')).rows[0].amounts.find((a) => a.until)?.until).toBe('2030-12-28');
  });

  it('refuses other files', () => {
    expect(() => readLetter([{ words: [{ s: 'Invoice', x: 1, y: 1, w: 9 }], h: [], v: [] }])).toThrow(LetterError);
  });

  it('gives every car its line', () => {
    const cars = [car('Zeta Smart + 1.2'), car('Zeta Smart + AMT 1.2'), car('Zeta Pure + PS 1.2'), car('Zeta Pure + S 1.2'), car('Zeta Creative 1.2'), car('Zeta Pure L 1.5 DK', 'Diesel'), car('Zeta Pure L 1.5', 'Diesel')];
    expect(assign(letter.rows, cars, false).map((a) => a.row?.max ?? 0)).toEqual([7700, 7000, 7700, 7000, 0, 1700, 0]);
  });

  it.each([
    ['Pure+ Family', 'Zeta Pure+A CNG', 2], ['Pure+ A (MT, AMT) & Creative MT Family', 'Zeta Pure+A CNG AMT', 3], ['Creative AMT Family', 'Zeta Creative+ AMT', 3],
    ['Pure+ A (MT, AMT) & Creative MT Family', 'Zeta Creative AMT', -1], ['Pure Family & Adventure Family (without L & DK)', 'Zeta Adventure+ L AT 1.5D', -1], ['Zeta (Non X PLs)', 'Zeta Smart X 1.2', -1], ['Zeta X', 'Zeta Smart X 1.2', 2],
  ])('%s and %s', (words, variant, score) => {
    expect(closeness(wanted('Zeta', words, false), car(variant), [car(variant)])).toBe(score);
  });

  it('keeps cars from before the facelift apart, and names words it does not know', () => {
    const all = [{ model: 'Punch', fuel: 'Petrol', variant: 'Punch2.0 Pure' }, { model: 'Punch', fuel: 'Petrol', variant: 'Punch Pure' }];
    expect(all.map((c) => closeness(wanted('Punch Outgoing', 'Punch Outgoing', false), c, all) >= 0)).toEqual([false, true]);
    expect(wanted('Zeta', 'Zeta Petrol Signature (without L & DK)', false).unknown).toEqual(['Signature']);
  });

  it('tells outgoing Punch EV and Sierra EV batteries apart from the 2026 cars', () => {
    const punch = [
      { model: 'Punch', fuel: 'Electric', variant: 'Adventure LR' },
      { model: 'Punch', fuel: 'Electric', variant: 'Smart' },
      { model: 'Punch', fuel: 'Electric', variant: 'Empowered 35' },
      { model: 'Punch', fuel: 'Electric', variant: 'Smart 30' },
      { model: 'Punch', fuel: 'Electric', variant: 'Adventure 40' },
      { model: 'Punch', fuel: 'Electric', variant: 'Adventure', modelYear: 2026 },
      { model: 'Punch', fuel: 'Electric', variant: 'Empowered', modelYear: 2025 },
    ];
    const long = wanted('Punch EV Outgoing', 'All LR', true);
    const smart = wanted('Punch EV Outgoing', 'Smart Variants', true);
    const medium = wanted('Punch EV Outgoing', 'All MR (Except Smart & Smart+)', true);
    // Bare 2026 "Adventure" is the current car. A 2025 Empowered is outgoing stock.
    expect(punch.map((c) => closeness(c.variant.startsWith('Smart') ? smart : c.variant === 'Empowered' ? medium : long, c, punch) >= 0)).toEqual([true, false, true, false, false, false, false]);
    const outgoingOnly = punch.filter((c) => !/\b(30|40)\b/.test(c.variant) && c.modelYear !== 2026 && c.variant !== 'Empowered');
    expect(closeness(smart, outgoingOnly[1], outgoingOnly) >= 0).toBe(true);
    const outgoingOffer = wanted('Punch EV Outgoing', 'Punch EV Outgoing', true);
    expect(closeness(outgoingOffer, punch[6], punch) >= 0).toBe(true);
    expect(closeness(outgoingOffer, punch[5], punch) >= 0).toBe(false);
    const sierra = [
      { model: 'Sierra', fuel: 'Electric', variant: 'Pure' },
      { model: 'Sierra', fuel: 'Electric', variant: 'Pure S' },
      { model: 'Sierra', fuel: 'Electric', variant: 'Empowered A' },
      { model: 'Sierra', fuel: 'Electric', variant: 'Adventure 75' },
      { model: 'Sierra', fuel: 'Electric', variant: 'Adventure' },
    ];
    expect(sierra.map((c) => closeness(wanted('Sierra EV', 'Sierra EV 63', true), c, sierra) >= 0)).toEqual([true, true, false, false, false]);
    expect(sierra.map((c) => closeness(wanted('Sierra EV', 'Sierra EV 75', true), c, sierra) >= 0)).toEqual([false, false, true, true, false]);
    const tiago = [
      { model: 'Tiago', fuel: 'Electric', variant: 'XE' },
      { model: 'Tiago', fuel: 'Electric', variant: 'XT' },
      { model: 'Tiago', fuel: 'Electric', variant: 'XT MR' },
      { model: 'Tiago', fuel: 'Electric', variant: 'XZ+ Tech Lux' },
      { model: 'Tiago', fuel: 'Electric', variant: 'Smart 19.2' },
    ];
    expect(tiago.map((c) => closeness(wanted('Tiago EV Outgoing', 'Tiago EV MR All', true), c, tiago) >= 0)).toEqual([true, false, true, false, false]);
    expect(tiago.map((c) => closeness(wanted('Tiago EV Outgoing', 'Tiago EV LR XZ+ All', true), c, tiago) >= 0)).toEqual([false, false, false, true, false]);
    const ice = [
      { model: 'Punch', fuel: 'Petrol', variant: 'Smart' },
      { model: 'Punch', fuel: 'Petrol', variant: 'Creative+' },
      { model: 'Punch', fuel: 'Petrol', variant: 'Punch 2.0 Pure' },
      { model: 'Punch', fuel: 'Petrol', variant: 'Pure' },
    ];
    expect(ice.map((c) => closeness(wanted('Punch Outgoing', 'Punch Outgoing', false), c, ice) >= 0)).toEqual([false, true, false, true]);
  });

  it('asks when the price list leaves out a fact that changes the offer', () => {
    const rows = [
      { key: 'lr', model: 'Punch EV Outgoing', cars: 'All LR', amounts: [], max: 145000, addsUp: true, onlyOne: false },
      { key: 'mr', model: 'Punch EV Outgoing', cars: 'All MR (Except Smart & Smart+)', amounts: [], max: 125000, addsUp: true, onlyOne: false },
      { key: 'smart', model: 'Punch EV Outgoing', cars: 'Smart Variants', amounts: [], max: 95000, addsUp: true, onlyOne: false },
      { key: '63', model: 'Sierra EV', cars: 'Sierra EV 63', amounts: [], max: 0, addsUp: true, onlyOne: false },
      { key: '75', model: 'Sierra EV', cars: 'Sierra EV 75', amounts: [], max: 70000, addsUp: true, onlyOne: false },
      { key: 'xt', model: 'Tiago EV Outgoing', cars: 'Tiago EV LR XT', amounts: [], max: 145000, addsUp: true, onlyOne: false },
      { key: 'mrtiago', model: 'Tiago EV Outgoing', cars: 'Tiago EV MR All', amounts: [], max: 65000, addsUp: true, onlyOne: false },
    ];
    const punch = { model: 'Punch', fuel: 'Electric', variant: 'Adventure', modelYear: 2026 };
    const asked = clarify(rows, punch, [punch], true);
    expect(asked?.choices.sort()).toEqual(['', 'lr', 'mr']);
    expect(asked?.reason).toContain('outgoing car or the 2026 car');
    expect(asked?.reason).toContain('medium range or long range');
    expect(clarify(rows, { model: 'Punch', fuel: 'Electric', variant: 'Smart', modelYear: 2026 }, [], true)?.reason).toContain('outgoing car or the 2026 car');
    expect(clarify(rows, { model: 'Punch', fuel: 'Electric', variant: 'Adventure LR', modelYear: 2026 }, [], true)).toBeNull();
    expect(clarify(rows, { model: 'Punch', fuel: 'Electric', variant: 'Adventure 40', modelYear: 2026 }, [], true)).toBeNull();
    expect(clarify(rows, { model: 'Sierra', fuel: 'Electric', variant: 'Adventure' }, [], true)?.choices.sort()).toEqual(['63', '75']);
    expect(clarify(rows, { model: 'Sierra', fuel: 'Electric', variant: 'Pure' }, [], true)).toBeNull();
    expect(clarify(rows, { model: 'Tiago', fuel: 'Electric', variant: 'XT' }, [], true)?.choices.sort()).toEqual(['mrtiago', 'xt']);
    expect(clarify(rows, { model: 'Tiago', fuel: 'Electric', variant: 'XE' }, [], true)).toBeNull();
    const petrol = [
      { key: 'mt', model: 'Nexon', cars: 'Nexon Petrol Manual Transmission (Smart+)', amounts: [], max: 10000, addsUp: true, onlyOne: false },
      { key: 'rest', model: 'Nexon', cars: 'Remaining All PLs of Nexon Petrol', amounts: [], max: 20000, addsUp: true, onlyOne: false },
    ];
    expect(clarify(petrol, { model: 'Nexon', fuel: 'Petrol', variant: 'Smart+' }, [], false)?.choices.sort()).toEqual(['mt', 'rest']);
    expect(clarify(petrol, { model: 'Nexon', fuel: 'Petrol', variant: 'Smart+ MT' }, [], false)).toBeNull();
  });

  it('gives lines a quotation can use', () => {
    const lines = schemeLines(letter, letter.rows[1], car('Zeta Pure + S 1.2'), []);
    const quote = (...codes: string[]) => () => calculateQuote({ exShowroom: 100000, lines, chosenCodes: codes.map((c) => `DISCOUNT:${c}`), additionalDiscount: 0, accessories: [], tcs: { enabled: false, threshold: 0, ratePercent: 0 } }).total;
    expect(quote('CONSUMER', 'LOYALTY', 'SSS TATA GROUP')()).toBe(88000);
    expect(quote('LOYALTY', 'EXCHANGE SCRAP')).toThrow('cannot be given together');
    // Without a main offer the carnival bonus is the offer for the old car: only one of the two.
    const alone = schemeLines(letter, letter.rows[2], car('Zeta Pure DK', 'Diesel'), []);
    expect(alone.filter((l) => l.group === 'EXCHANGE').map((l) => [l.label, l.amount])).toEqual([['Exchange bonus', 500], ['Scrap bonus', 700]]);
  });
});
