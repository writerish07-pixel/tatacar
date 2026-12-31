import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { colourName } from './pricing.columns';

/** A quotation may be made before the customer picks a colour. A booking may not. */
export const NO_COLOUR = 'Not decided';

interface Car { model: string; fuel: string; variant: string; modelYear: number }
const same = (value: string) => ({ equals: value, mode: 'insensitive' as const });

/** The colour as the dealer writes it, if this exact car comes in it. */
export async function colourOf(tx: Prisma.TransactionClient, car: Car, wanted: string): Promise<string> {
  const where = { model: same(car.model), fuel: same(car.fuel), variant: same(car.variant), modelYear: car.modelYear };
  const [price, units] = await Promise.all([
    tx.priceListItem.findFirst({ where, select: { colours: true } }),
    tx.inventoryUnit.findMany({ where: { ...where, status: { not: 'DELIVERED' } }, distinct: ['colour'], select: { colour: true } }),
  ]);
  const all = [...(price?.colours ?? []), ...units.map((u) => u.colour)];
  // Nobody has listed this car's colours yet, so the salesperson's word is taken.
  if (all.length === 0) return colourName(wanted.trim());
  const found = all.find((c) => c.toLowerCase() === wanted.trim().toLowerCase());
  if (!found) throw new BadRequestException(`${car.model} ${car.variant} does not come in ${wanted.trim()}. Choose a colour from the list`);
  return found;
}
