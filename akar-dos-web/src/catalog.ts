import { useLoad } from './ui';

export type Group = 'EXCHANGE' | 'LOYALTY' | 'CORPORATE' | 'RTO' | 'RTO_EXTRA' | 'INSURANCE' | 'ADDON' | 'WARRANTY' | 'COATING';
export interface Line { code: string; label: string; kind: 'DISCOUNT' | 'CHARGE'; amount: number; optional: boolean; group?: Group; needs?: string[]; not?: string[]; until?: string; ends?: string }
export interface Price { id: string; vehicleType: string; model: string; fuel: string; variant: string; modelYear: number; exShowroom: string; colours: string[] }
export interface Accessory { id: string; name: string; model: string; price: string }
interface Named { id: string; name: string }
export interface Catalog {
  prices: Price[];
  accessories: Accessory[];
  staff: Array<{ id: string; name: string; role: string; vehicleType: string; tl: Named | null; sm: Named | null; gm: Named | null }>;
  stock: Array<{ model: string; fuel: string; variant: string; colour: string; modelYear: number; status: string; count: number }>;
  bookingDocuments: string[];
  banks: string[];
  showrooms: string[];
  cars: Array<{ model: string; fuel: string; vehicleType: string }>;
}
export const useCatalog = () => useLoad<Catalog>('/catalog');
export const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const uniq = (values: string[]) => [...new Map(values.map((v) => [v.toLowerCase(), v])).values()];

export const NO_COLOUR = 'Not decided';

/** "Harrier EV" accessories fit the electric Harrier; "Punch" accessories fit the Punch 2.0 when it has none of its own. */
export function accessoriesFor(list: Accessory[], car: { model: string; fuel: string }): Accessory[] {
  const plain = car.model.replace(/\s+\d+(\.\d+)?$/, '');
  const names = [...(/^(ev|electric)$/i.test(car.fuel) ? [`${car.model} EV`, `${plain} EV`] : []), car.model, plain];
  const own = names.map((n) => list.filter((a) => eq(a.model, n))).find((l) => l.length) ?? [];
  return [...own, ...list.filter((a) => a.model === 'ALL')];
}

/** Equal monthly instalment on a reducing balance. 0 when something is missing. */
export function emi({ amount = 0, months = 0, rate = 0 }: { amount?: number; months?: number; rate?: number }): number {
  if (!amount || !months) return 0;
  const r = rate / 1200;
  return r ? (amount * r) / (1 - (1 + r) ** -months) : amount / months;
}

const sameCar = (x: { model: string; fuel: string; variant: string; modelYear: number }, car: { model: string; fuel: string; variant: string; modelYear: number }) =>
  eq(x.model, car.model) && eq(x.fuel, car.fuel) && eq(x.variant, car.variant) && x.modelYear === car.modelYear;

/** Free cars of this model, variant and year. A colour narrows it to that colour. */
export function freeOf(cat: Pick<Catalog, 'stock'>, car: { model: string; fuel: string; variant?: string; modelYear?: number; colour?: string }): number {
  return cat.stock.filter((u) => u.status === 'AVAILABLE' && eq(u.model, car.model) && eq(u.fuel, car.fuel) && (!car.variant || eq(u.variant, car.variant)) && (car.modelYear === undefined || u.modelYear === car.modelYear) && (!car.colour || eq(u.colour, car.colour))).reduce((n, u) => n + u.count, 0);
}

/** Every colour one exact car comes in, from the price list and the stock, with the number free now. */
export function coloursOf(cat: Pick<Catalog, 'prices' | 'stock'>, car: { model: string; fuel: string; variant: string; modelYear: number }): Array<{ colour: string; free: number }> {
  const units = cat.stock.filter((x) => sameCar(x, car));
  return uniq([...units.map((u) => u.colour), ...cat.prices.filter((x) => sameCar(x, car)).flatMap((p) => p.colours)])
    .map((colour) => ({ colour, free: units.filter((u) => eq(u.colour, colour) && u.status === 'AVAILABLE').reduce((n, u) => n + u.count, 0) }));
}
