import { Injectable } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Workbook, type DataValidation, type Worksheet } from 'exceljs';
import { JOBS } from '../common/logins';
import { PrismaService } from '../prisma/prisma.service';
import { PRICE_COLUMNS } from './pricing.columns';
import type { PriceLine } from './pricing.engine';
import { SETTING_NAMES, SettingsService } from './settings.service';

export const TEMPLATE_KINDS = ['prices', 'stock', 'staff', 'newstaff', 'logins', 'details', 'leads'] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

const TATA = ['Altroz', 'Curvv', 'Harrier', 'Nexon', 'Punch', 'Safari', 'Sierra', 'Tiago', 'Tigor'];
const FUELS = ['Petrol', 'Diesel', 'CNG', 'Electric'];
const SOURCES = ['Walk-in', 'Phone', 'Reference', 'Website', 'Social media', 'Event', 'Company lead', 'Exchange mela'];
/** Rows below the headings that carry the dropdowns. */
const LAST = 3000;

const HEADINGS = [
  'CONSUMER', 'EXCHANGE', 'ADDITIONAL EXCHANGE', 'EXCHANGE SCRAP', 'ADDITIONAL EXCHANGE SCRAP', 'ICE to EV', 'EV to EV', 'INTERVENTION', 'CORPORATE TOP 10', 'CORPORATE TOP 20',
  'RAS SUPPORT', 'RAS EXCHANGE/SCRAP', 'MSME', 'SOLAR', 'GRID', 'RTO', 'BH RTO', 'Scrap RTO', 'COD', 'TRC', 'Insurance', 'RSA', 'Key Replacement', 'Engine Protection', 'RTI', 'Tyre and Alloy Cover',
  'Consumables', 'Personal Belongings', 'Battery Protection', 'EW 1 Year', 'EW 2 Year', 'EW 3 Year', 'Accessories kit', 'FastTag',
];
const plain = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const byName = (a: string, b: string): number => a.toLowerCase().localeCompare(b.toLowerCase(), 'en');
const uniq = (list: string[]): string[] => [...new Map(list.filter(Boolean).map((v) => [v.toLowerCase(), v])).values()].sort(byName);
const letter = (n: number): string => (n > 26 ? letter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));

interface Car { model: string; fuel: string; variant: string; modelYear: number; colours: string[] }
type Rule = Partial<DataValidation> & Pick<DataValidation, 'type'>;
type Value = string | number | Date | null;

/** One workbook: a hidden sheet of lists, and the sheets whose dropdowns read them. */
class Book {
  readonly wb = new Workbook();
  private readonly lists = this.wb.addWorksheet('Lists', { state: 'hidden' });
  private column = 0;

  /** A plain list under a name that every sheet can use. */
  list(name: string, values: string[] | number[]): void {
    this.columns([name], (values.length ? values : ['']).map((v) => [v]));
  }
  /** Rows of [what was chosen so far, next choice], sorted so that equal keys stand together. */
  pairs(name: string, rows: Array<[string, string | number]>): void {
    const all = [...new Map(rows.map((r) => [`${r[0]}>${r[1]}`.toLowerCase(), r])).values()].sort((a, b) => byName(a[0], b[0]) || byName(String(a[1]), String(b[1])));
    this.columns([name, `${name}Next`], all.length ? all : [['', '']]);
  }
  private columns(names: string[], rows: Array<Array<string | number>>): void {
    for (const [i, name] of names.entries()) {
      const col = letter(++this.column);
      this.lists.getCell(`${col}1`).value = `List ${name}`;
      rows.forEach((r, n) => { this.lists.getCell(`${col}${n + 2}`).value = r[i]; });
      this.wb.definedNames.add(`Lists!$${col}$2:$${col}$${rows.length + 1}`, name);
    }
  }

  sheet(name: string, headings: Array<[string, number, string?]>, rows: Value[][]): Worksheet {
    const ws = this.wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1, xSplit: headings.length > 12 ? 4 : 0 }] });
    ws.columns = headings.map(([header, width]) => ({ header, width }));
    headings.forEach(([, , colour = 'FF1F3A5F'], i) => {
      const c = ws.getCell(1, i + 1);
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colour } };
      c.alignment = { wrapText: true, vertical: 'middle' };
    });
    ws.getRow(1).height = 32;
    ws.addRows(rows);
    return ws;
  }
  notes(lines: Array<[string, string]>): void {
    const ws = this.wb.addWorksheet('How to fill');
    ws.columns = [{ width: 28 }, { width: 100, style: { alignment: { wrapText: true, vertical: 'top' } } }];
    ws.addRows(lines);
    ws.getColumn(1).font = { bold: true };
  }
  async file(): Promise<string> {
    return Buffer.from(await this.wb.xlsx.writeBuffer()).toString('base64');
  }
}

/** Puts one rule on a whole column. */
function rule(ws: Worksheet, heading: string, r: Rule): void {
  const at = (ws.getRow(1).values as string[]).indexOf(heading);
  const col = letter(at);
  // exceljs has this method but leaves it out of its types.
  (ws as unknown as { dataValidations: { add(range: string, v: unknown): void } }).dataValidations.add(`${col}2:${col}${LAST}`, { allowBlank: true, showErrorMessage: true, errorStyle: 'stop', errorTitle: heading, ...r });
}
const pick = (formula: string, error = 'Choose from the list.'): Rule => ({ type: 'list', formulae: [formula], error });
/** A list that a new name may be added to, after Excel asks. */
const pickOrNew = (formula: string, what: string): Rule => ({ type: 'list', formulae: [formula], errorStyle: 'warning', error: `This ${what} is not in the list. Say Yes only if it is really new and you have checked the spelling.` });
const loginRule = (col: string): Rule => ({ type: 'custom', formulae: [`AND(LEN($${col}2)>=3,ISERROR(FIND(" ",$${col}2)),COUNTIF($${col}$2:$${col}$${LAST},$${col}2)=1)`], error: 'At least 3 letters, digits or _, no spaces, and different for each person.' });
const passwordRule = (col: string): Rule => ({ type: 'custom', formulae: [`AND(LEN($${col}2)>=8,LEN($${col}2)<=72,ISERROR(FIND(" ",$${col}2)))`], error: 'At least 8 characters, no spaces.' });
const money: Rule = { type: 'decimal', operator: 'greaterThanOrEqual', formulae: [0], error: 'Write an amount in digits only.' };
/** The next choice for a key. With no entry for the key, `otherwise` is offered. */
const next = (name: string, key: string, otherwise?: string): string => {
  const found = `OFFSET(INDEX(${name}Next,1),MATCH(${key},${name},0)-1,0,COUNTIF(${name},${key}),1)`;
  return otherwise ? `IF(COUNTIF(${name},${key})=0,${otherwise},${found})` : found;
};
const FUEL_KEY = '$A2';
const VARIANT_KEY = '$A2&"|"&$B2';
const YEAR_KEY = '$A2&"|"&$B2&"|"&$C2';
const COLOUR_KEY = '$A2&"|"&$B2&"|"&$C2&"|"&$D2';

/** Excel files made from the live lists, so that a car is chosen and never typed. */
@Injectable()
export class TemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async make(kind: TemplateKind): Promise<{ name: string; base64: string }> {
    const book = new Book();
    const name = await { prices: () => this.prices(book), stock: () => this.stock(book), staff: () => this.staff(book), newstaff: () => this.newStaff(book), logins: () => this.logins(book), details: () => this.details(book), leads: () => this.leads(book) }[kind]();
    return { name: `${name}.xlsx`, base64: await book.file() };
  }

  private async cars(): Promise<Car[]> {
    const [prices, units] = await Promise.all([
      this.prisma.priceListItem.findMany({ where: { active: true }, select: { model: true, fuel: true, variant: true, modelYear: true, colours: true } }),
      this.prisma.inventoryUnit.findMany({ where: { status: { not: 'DELIVERED' } }, select: { model: true, fuel: true, variant: true, modelYear: true, colour: true } }),
    ]);
    return [...prices, ...units.map(({ colour, ...u }) => ({ ...u, colours: [colour] }))];
  }

  /** Model, then its fuels, their variants, their years, their colours. */
  private carLists(book: Book, cars: Car[]): void {
    book.list('Models', uniq(cars.length ? cars.map((c) => c.model) : TATA));
    book.list('Fuels', FUELS);
    book.list('Colours', uniq(cars.flatMap((c) => c.colours)));
    book.pairs('FuelOf', cars.map((c) => [c.model, c.fuel]));
    book.pairs('VariantOf', cars.map((c) => [`${c.model}|${c.fuel}`, c.variant]));
    book.pairs('YearOf', cars.map((c) => [`${c.model}|${c.fuel}|${c.variant}`, c.modelYear]));
    book.pairs('ColourOf', cars.flatMap((c) => c.colours.map((x): [string, string] => [`${c.model}|${c.fuel}|${c.variant}|${c.modelYear}`, x])));
  }

  /** Turns the row red when an earlier choice was changed and the later ones no longer fit. */
  private markMismatch(ws: Worksheet, list: string, key: string, upTo: string, last: string): void {
    ws.addConditionalFormatting({
      ref: `A2:${upTo}${LAST}`,
      rules: [{ type: 'expression', priority: 1, formulae: [`AND($${last}2<>"",COUNTIF(${list},${key})=0)`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFF9C9C4' } } } }],
    });
  }

  private async prices(book: Book): Promise<string> {
    const [items, accessories, settings] = await Promise.all([
      this.prisma.priceListItem.findMany({ where: { active: true }, orderBy: [{ model: 'asc' }, { fuel: 'asc' }, { modelYear: 'desc' }, { exShowroom: 'asc' }] }),
      this.prisma.accessory.findMany({ where: { active: true }, orderBy: [{ model: 'asc' }, { name: 'asc' }] }),
      this.settings.get(),
    ]);
    this.carLists(book, items);
    const year = new Date().getFullYear();
    book.list('Years', [year + 1, year, year - 1, year - 2]);
    book.list('Variants', uniq(items.map((i) => i.variant)));
    const accModels = uniq([...(items.length ? items.map((i) => i.model) : TATA), ...accessories.map((a) => a.model)]).filter((m) => m !== 'ALL');
    book.list('AccessoryModels', ['ALL', ...accModels]);
    book.list('AccessoryNames', uniq(accessories.map((a) => a.name)));

    const linesOf = (i: (typeof items)[number]) => i.lines as unknown as PriceLine[];
    const known = HEADINGS.map((h) => ({ heading: h, column: PRICE_COLUMNS.find((c) => c.names.includes(plain(h)))! }));
    const codes = new Set(PRICE_COLUMNS.map((c) => c.code));
    // Schemes and charges the dealer added under a name of their own.
    const own = [...new Map(items.flatMap(linesOf).filter((l) => !codes.has(l.code)).map((l) => [l.code, `${l.kind === 'DISCOUNT' ? 'Discount' : l.optional ? 'Optional' : 'Charge'}: ${l.label}`])).entries()];
    const colour = (kind: string) => (kind === 'DISCOUNT' ? 'FF1D6B43' : 'FF7D4F00');
    const limits = ['Sales Limit', 'TL Limit', 'Manager Limit'];
    const ws = book.sheet('Price list', [
      ['Model', 14], ['Fuel', 11], ['Variant', 38], ['Year', 8], ['ESP', 13],
      ...known.map(({ heading, column }): [string, number, string] => [heading, 14, colour(column.kind)]),
      ...own.map(([code, heading]): [string, number, string] => [heading, 18, colour(code.startsWith('DISCOUNT') ? 'DISCOUNT' : 'CHARGE')]),
      ...limits.map((l): [string, number, string] => [l, 13, 'FFA32A21']),
    ], items.map((i) => {
      const amount = new Map(linesOf(i).map((l) => [l.code, l.amount]));
      const cap = (v: unknown) => (v === null ? null : Number(v));
      return [i.model, i.fuel, i.variant, i.modelYear, Number(i.exShowroom), ...known.map((k) => amount.get(k.column.code) ?? null), ...own.map(([code]) => amount.get(code) ?? null), cap(i.salesCap), cap(i.leaderCap), cap(i.managerCap)];
    }));
    rule(ws, 'Model', pickOrNew('Models', 'model'));
    rule(ws, 'Fuel', pick('Fuels'));
    rule(ws, 'Variant', pickOrNew(next('VariantOf', VARIANT_KEY, 'Variants'), 'variant'));
    rule(ws, 'Year', pick('Years'));
    for (const h of ['ESP', ...HEADINGS, ...own.map(([, h]) => h), ...limits]) rule(ws, h, money);

    const colours = book.sheet('Colours', [['Model', 14], ['Fuel', 11], ['Variant', 38], ['Color_Name', 26]],
      [...new Map(items.flatMap((i) => i.colours.map((c): [string, string[]] => [`${i.model}|${i.fuel}|${i.variant}|${c}`.toLowerCase(), [i.model, i.fuel, i.variant, c]]))).values()]);
    rule(colours, 'Model', pickOrNew('Models', 'model'));
    rule(colours, 'Fuel', pick('Fuels'));
    rule(colours, 'Variant', pickOrNew(next('VariantOf', VARIANT_KEY, 'Variants'), 'variant'));
    rule(colours, 'Color_Name', pickOrNew('Colours', 'colour'));

    const acc = book.sheet('Accessories', [['Model', 16], ['Name', 30], ['Amount', 12]], accessories.map((a) => [a.model, a.name, Number(a.price)]));
    rule(acc, 'Model', pick('AccessoryModels', 'Choose the model. ALL fits every car.'));
    rule(acc, 'Name', pickOrNew('AccessoryNames', 'accessory'));
    rule(acc, 'Amount', money);

    const coating = book.sheet('Coatings', [['Coating', 28], ['Amount', 12]], settings.coatings.split('\n').filter((c) => c.includes(':')).map((c) => [c.slice(0, c.lastIndexOf(':')).trim(), Number(c.slice(c.lastIndexOf(':') + 1).replace(/[₹,\s]/g, '')) || null]));
    rule(coating, 'Amount', money);
    book.sheet('Banks', [['Bank', 32]], settings.loanBanks.split('\n').filter(Boolean).map((b) => [b]));

    book.notes([
      ['Dropdowns', 'Click a cell and press the arrow. Choose Model first, then Fuel, then Variant. Each list shows only what fits the choice before it.'],
      ['A new variant or colour', 'Only this file can add one. Write it in the Price list sheet, and with the same spelling in the Colours sheet. Excel asks if you are sure, press Yes. After the upload it appears in the dropdowns everywhere.'],
      ['Change prices', 'The file holds the price list now in the app. Change the amounts and upload it again.'],
      ['Your own sheet', 'The price tab of your STOCK SHEET workbook can also be uploaded as it is. Schemes and limits, which it does not have, stay as they are.'],
      ['0', 'The car does not have it, and nobody can choose it in a quotation. ₹1 counts as 0.'],
      ['Empty', 'With Update, the amount already in the app stays. With Replace, or for a new car, empty counts as 0.'],
      ['Colours of the headings', 'Blue: the car. Green: discounts. Brown: charges. Red: limits. Do not change the headings.'],
      ['EXCHANGE, EXCHANGE SCRAP', 'Only one of the two can be given. Each ADDITIONAL bonus needs its own offer.'],
      ['ICE to EV, EV to EV', 'Only one of the two can be given.'],
      ['CORPORATE TOP 10, TOP 20, MSME, SOLAR', 'Only one of the four can be given.'],
      ['RTO, BH RTO, Scrap RTO', 'The salesperson chooses one. COD is the scrap certificate when we arrange it.'],
      ['RSA to Battery Protection', 'Insurance add-ons. They can be chosen only with our insurance.'],
      ['Sales, TL and Manager Limit', "The most each post may give as Additional discount and SSS together. A limit written for the person in Staff counts instead."],
      ['Own scheme or charge', 'Add a column named "Discount: Festival", "Charge: Handling" or "Optional: Dash cam".'],
    ]);
    return 'price-list';
  }

  private async stock(book: Book): Promise<string> {
    const [cars, settings, units] = await Promise.all([
      this.cars(), this.settings.get(),
      this.prisma.inventoryUnit.findMany({ where: { status: { in: ['AVAILABLE', 'TRANSIT', 'DEMO', 'BLOCKED'] } }, orderBy: [{ model: 'asc' }, { variant: 'asc' }, { stockDate: 'asc' }] }),
    ]);
    this.carLists(book, cars);
    const status = { AVAILABLE: 'Available', TRANSIT: 'Transit', DEMO: 'Demo', BLOCKED: 'Blocked' } as Record<string, string>;
    book.list('Statuses', Object.values(status));
    book.list('Locations', uniq([settings.companyAddress, ...settings.companyBranches.split('\n'), ...units.map((u) => u.location ?? '')].map((s) => s.trim())));
    const ws = book.sheet('Stock', [['Model', 14], ['Fuel', 11], ['Variant', 38], ['Year', 8], ['Colour', 22], ['Chassis No', 24], ['Engine No', 24], ['Stock Date', 13], ['Status', 12], ['Held For', 32], ['Location', 30], ['Key No', 10]],
      units.map((u) => [u.model, u.fuel, u.variant, u.modelYear, u.colour, u.vin, u.engineNo, u.stockDate, status[u.status], u.heldFor, u.location, u.keyNumber]));
    ws.getColumn(8).numFmt = 'dd/mm/yyyy';
    for (const c of [6, 7]) ws.getColumn(c).numFmt = '@';
    const inList = 'Choose from the list. A new car is added in the price list file first.';
    rule(ws, 'Model', pick('Models', inList));
    rule(ws, 'Fuel', pick(next('FuelOf', FUEL_KEY), inList));
    rule(ws, 'Variant', pick(next('VariantOf', VARIANT_KEY), inList));
    rule(ws, 'Year', pick(next('YearOf', YEAR_KEY), inList));
    rule(ws, 'Colour', pick(next('ColourOf', COLOUR_KEY, 'Colours'), inList));
    rule(ws, 'Chassis No', { type: 'custom', formulae: [`AND(LEN($F2)>=6,LEN($F2)<=20,COUNTIF($F$2:$F$${LAST},$F2)=1)`], error: 'The chassis number must have 6 to 20 characters and be written only once.' });
    rule(ws, 'Stock Date', { type: 'date', operator: 'between', formulae: [new Date(Date.UTC(2015, 0, 1)), new Date(Date.UTC(new Date().getFullYear() + 1, 11, 31))], error: 'Write the date like 31/12/2026.' });
    rule(ws, 'Status', pick('Statuses'));
    rule(ws, 'Location', pickOrNew('Locations', 'place'));
    this.markMismatch(ws, 'YearOf', YEAR_KEY, 'E', 'D');
    book.notes([
      ['Dropdowns', 'Choose Model, Fuel, Variant, Year and Colour in this order. Each list shows only what fits the choice before it.'],
      ['Red row', 'You changed an earlier choice and the later ones no longer fit. Choose them again.'],
      ['Only these are typed', 'Chassis number, engine number, date and key number, because they are different for every car. Excel refuses a chassis number written twice.'],
      ['Status', 'Available: free for customers. Transit: on the way. Demo: test drive car. Blocked: not for sale now, or promised outside the app.'],
      ['Held For', 'A customer who was promised this car outside the app. A car with a name here is blocked. Remove the name to make it free, and choose Available.'],
      ['Cars in this file', 'The stock now in the app, without cars allotted to a booking.'],
      ['Your own sheet', 'Your STOCK SHEET workbook and the DealerStock sheet of Tata can also be uploaded without any change.'],
    ]);
    return 'stock';
  }

  private async staff(book: Book): Promise<string> {
    const people = await this.prisma.user.findMany({ where: { role: { not: 'OWNER' }, status: 'ACTIVE' }, orderBy: [{ role: 'asc' }, { name: 'asc' }] });
    const order: string[] = ['GM', 'EV_MANAGER', 'PV_MANAGER', 'TL', 'SALES'];
    const place = (r: string) => (order.includes(r) ? order.indexOf(r) : order.length);
    const idOf = new Map(people.map((p) => [p.id, p.salesTeamId]));
    book.list('Jobs', [...order, ...Object.keys(UserRole).filter((r) => r !== 'OWNER' && !order.includes(r))]);
    book.list('Sells', ['ALL', 'PV', 'EV']);
    const ws = book.sheet('Staff', [['Login ID', 20], ['Name', 28], ['Role', 24], ['Vehicle Type', 14], ['Reports To', 20], ['Discount Limit', 14], ['Password', 18]],
      people.sort((a, b) => place(a.role) - place(b.role)).map((p) => [p.salesTeamId, p.name, p.role, p.vehicleType, idOf.get(p.teamLeaderId ?? p.managerId ?? '') ?? null, Number(p.discountCap ?? 0), null]));
    ws.getColumn(7).numFmt = '@';
    rule(ws, 'Login ID', loginRule('A'));
    rule(ws, 'Role', pick('Jobs'));
    rule(ws, 'Vehicle Type', pick('Sells'));
    rule(ws, 'Reports To', pick(`OFFSET($A$2,0,0,MAX(1,COUNTA($A$2:$A$${LAST})),1)`, 'Choose a Login ID from the first column.'));
    rule(ws, 'Discount Limit', money);
    rule(ws, 'Password', passwordRule('G'));
    book.notes([
      ['Only these are typed', 'Login ID, name, discount limit and first password. The rest is chosen.'],
      ['Reports To', 'The list shows every Login ID in the first column. Write seniors first: GM, sales managers, team leaders, salespeople.'],
      ['Discount Limit', 'The most this person may give on any car without approval. Empty or 0 keeps the limit in the app; take a limit away in the Staff screen.'],
      ['People in this file', 'Everyone with a login now, except the owner. Leave their password empty to keep it.'],
      ['Password', 'Needed only for new people. Someone who already uses a password of their own keeps it. Delete the file after the upload.'],
    ]);
    return 'staff';
  }

  /** Everyone in the app. Only the two columns to fill can be written in. */
  private async logins(book: Book): Promise<string> {
    const order = Object.keys(JOBS);
    const people = await this.prisma.user.findMany({ where: { role: { not: 'OWNER' }, status: 'ACTIVE' }, include: { teamLeader: { select: { name: true } }, manager: { select: { name: true } } }, orderBy: { name: 'asc' } });
    const ws = book.sheet('Login IDs and passwords', [['Staff Name', 30], ['Job', 24], ['Reports To', 28], ['Current Login ID', 24], ['New Login ID', 24, 'FF1D6B43'], ['New Password', 22, 'FF1D6B43']],
      people.sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role)).map((p) => [p.name, JOBS[p.role], (p.teamLeader ?? p.manager)?.name ?? null, p.salesTeamId, null, null]));
    people.forEach((_, i) => {
      for (const c of [5, 6]) {
        const cell = ws.getCell(i + 2, c);
        cell.protection = { locked: false };
        cell.numFmt = '@';
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF8E1' } };
      }
    });
    rule(ws, 'New Login ID', loginRule('E'));
    rule(ws, 'New Password', passwordRule('F'));
    await ws.protect('', { formatColumns: true, sort: true, autoFilter: true });
    book.notes([
      ['Fill only', 'New Login ID and New Password, the two yellow columns. The other columns are fixed.'],
      ['New Login ID', 'Letters, digits and _ only, without spaces, like RAVI_01. Different for each person. Empty: the current Login ID stays.'],
      ['New Password', 'At least 8 characters, no spaces. Small and capital letters count. Give each person a different one. Empty: the password stays.'],
      ['First sign-in', 'The person signs in with these and must then choose a password of their own, which nobody else knows.'],
      ['Upload', 'Save the file and upload it in the app under Upload lists. A person whose password is filled is signed out of the app everywhere.'],
      ['Share', "Send each person only their own Login ID and password, and the app's address. Then delete this file."],
    ]);
    return 'login-ids-and-passwords';
  }

  /** An empty sheet for people who are not in the app yet. */
  private async newStaff(book: Book): Promise<string> {
    const order = Object.keys(JOBS);
    const seniors = await this.prisma.user.findMany({ where: { status: 'ACTIVE', role: { in: ['GM', 'EV_MANAGER', 'PV_MANAGER', 'TL'] } }, select: { salesTeamId: true, name: true, role: true }, orderBy: { name: 'asc' } });
    book.list('Jobs', order.slice(1).map((r) => JOBS[r as UserRole]));
    book.list('Sells', ['EV and PV', 'PV', 'EV']);
    book.list('Seniors', seniors.sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role)).map((p) => `${p.salesTeamId} - ${p.name}`));
    const ws = book.sheet('New staff', [['Name', 30], ['Job', 24], ['Reports To', 40], ['New Login ID', 24], ['First Password', 22], ['Sells', 14], ['Discount Limit', 14]], []);
    for (const c of [4, 5]) ws.getColumn(c).numFmt = '@';
    rule(ws, 'Job', pick('Jobs'));
    rule(ws, 'Reports To', { ...pick('Seniors'), errorStyle: 'warning', error: 'This person is not in the list. Say Yes only if it is the Login ID of someone in a row above.' });
    rule(ws, 'New Login ID', loginRule('D'));
    rule(ws, 'First Password', passwordRule('E'));
    rule(ws, 'Sells', pick('Sells'));
    rule(ws, 'Discount Limit', money);
    book.notes([
      ['One row for each new person', 'People already in the app are not written here. For them use the file Login IDs and passwords.'],
      ['Example', 'Name: Ravi Sharma. Job: Sales consultant. Reports To: choose the team leader. New Login ID: RAVI_01. First Password: Ravi@4821. Sells: EV and PV. Discount Limit: 5000.'],
      ['Needed', 'Name, Job, New Login ID and First Password.'],
      ['Reports To', 'For salespeople, team leaders and sales managers only. Other jobs leave it empty. If the senior is also new, write them in a row above and write their New Login ID here.'],
      ['New Login ID', 'Letters, digits and _ only, without spaces. Different for each person.'],
      ['First Password', 'At least 8 characters, no spaces. The person must choose their own at the first sign-in.'],
      ['Sells', 'Empty counts as EV and PV.'],
      ['Discount Limit', 'The most this person may give on any car without approval. Empty: the limit in the price list counts.'],
    ]);
    return 'new-staff';
  }

  private async details(book: Book): Promise<string> {
    const s = await this.settings.get();
    const ws = book.sheet('Dealer details', [['Setting', 24], ['Value', 90]], Object.entries(SETTING_NAMES).map(([label, key]) => [label[0].toUpperCase() + label.slice(1), String(s[key]) || null]));
    ws.getColumn(2).numFmt = '@';
    ws.getColumn(2).alignment = { wrapText: true, vertical: 'top' };
    book.notes([['Value', 'Fill the second column only. Press Alt+Enter for a new line inside a cell. Empty rows are not changed.']]);
    return 'dealer-details';
  }

  private async leads(book: Book): Promise<string> {
    const [cars, people] = await Promise.all([this.cars(), this.prisma.user.findMany({ where: { status: 'ACTIVE', role: { in: ['SALES', 'TL'] } }, select: { salesTeamId: true }, orderBy: { salesTeamId: 'asc' } })]);
    this.carLists(book, cars);
    book.list('Sources', SOURCES);
    book.list('Sellers', people.map((p) => p.salesTeamId));
    const ws = book.sheet('Enquiries', [['Model', 14], ['Fuel', 11], ['Name', 28], ['Mobile', 14], ['Source', 16], ['Salesperson', 20], ['Address', 40]], []);
    rule(ws, 'Model', pick('Models'));
    rule(ws, 'Fuel', pick(next('FuelOf', FUEL_KEY)));
    rule(ws, 'Mobile', { type: 'custom', formulae: ['AND(ISNUMBER(--$D2),LEN($D2)=10,--$D2>=6000000000)'], error: 'A 10-digit mobile number.' });
    rule(ws, 'Source', pick('Sources'));
    rule(ws, 'Salesperson', pick('Sellers'));
    this.markMismatch(ws, 'VariantOf', VARIANT_KEY, 'B', 'B');
    book.notes([['Only these are typed', 'Name, mobile and address.'], ['Salesperson', 'Leave empty and the app shares the customers out in turn.'], ['Mobile', 'A number that already has an open enquiry is skipped.']]);
    return 'enquiries';
  }
}
