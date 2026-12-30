import { useLoad } from './ui';

export interface Line { code: string; label: string; kind: 'DISCOUNT' | 'CHARGE'; amount: number; optional: boolean }
export interface Price { id: string; vehicleType: string; model: string; fuel: string; variant: string; modelYear: number; exShowroom: string; colours: string[]; lines: Line[] }
export interface Accessory { id: string; name: string; model: string; price: string }
interface Named { id: string; name: string }
export interface Catalog {
  prices: Price[];
  accessories: Accessory[];
  staff: Array<{ id: string; name: string; role: string; vehicleType: string; tl: Named | null; sm: Named | null; gm: Named | null }>;
  stock: Array<{ model: string; fuel: string; variant: string; colour: string; modelYear: number; status: string; count: number }>;
  bookingDocuments: string[];
  cars: Array<{ model: string; fuel: string; vehicleType: string }>;
}
export const useCatalog = () => useLoad<Catalog>('/catalog');
export const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const uniq = (values: string[]) => [...new Map(values.map((v) => [v.toLowerCase(), v])).values()];

/** Every colour one exact car comes in, from the price list and the stock, with the number free now. */
export function coloursOf(cat: Pick<Catalog, 'prices' | 'stock'>, car: { model: string; fuel: string; variant: string; modelYear: number }): Array<{ colour: string; free: number }> {
  const fits = (x: { model: string; fuel: string; variant: string; modelYear: number }) => eq(x.model, car.model) && eq(x.fuel, car.fuel) && eq(x.variant, car.variant) && x.modelYear === car.modelYear;
  const units = cat.stock.filter(fits);
  return uniq([...units.map((u) => u.colour), ...cat.prices.filter(fits).flatMap((p) => p.colours)])
    .map((colour) => ({ colour, free: units.filter((u) => eq(u.colour, colour) && u.status === 'AVAILABLE').reduce((n, u) => n + u.count, 0) }));
}
