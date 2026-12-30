import { useLoad } from './ui';

export interface Line { code: string; label: string; kind: 'DISCOUNT' | 'CHARGE'; amount: number; optional: boolean }
export interface Price { id: string; vehicleType: string; model: string; fuel: string; variant: string; modelYear: number; exShowroom: string; lines: Line[] }
export interface Accessory { id: string; name: string; model: string; price: string }
export interface Catalog {
  prices: Price[];
  accessories: Accessory[];
  staff: Array<{ id: string; name: string; role: string; vehicleType: string }>;
  stock: Array<{ model: string; fuel: string; variant: string; colour: string; modelYear: number; status: string; count: number }>;
  bookingDocuments: string[];
  cars: Array<{ model: string; fuel: string; vehicleType: string }>;
}
export const useCatalog = () => useLoad<Catalog>('/catalog');
export const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const uniq = (values: string[]) => [...new Map(values.map((v) => [v.toLowerCase(), v])).values()];
