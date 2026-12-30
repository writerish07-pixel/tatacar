import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

interface Car { model: string; fuel: string; variant: string; modelYear: number }
const same = (value: string) => ({ equals: value, mode: 'insensitive' as const });

/** The colour as the dealer writes it, if this exact car comes in it. */
export async function colourOf(tx: Prisma.TransactionClient, car: Car, wanted: string): Promise<string> {
  const where = { model: same(car.model), fuel: same(car.fuel), variant: same(car.variant), modelYear: car.modelYear };
  const [price, units] = await Promise.all([
    tx.priceListItem.findFirst({ where, select: { colours: true } }),
    tx.inventoryUnit.findMany({ where: { ...where, status: { not: 'DELIVERED' } }, distinct: ['colour'], select: { colour: true } }),
  ]);
  const found = [...(price?.colours ?? []), ...units.map((u) => u.colour)].find((c) => c.toLowerCase() === wanted.trim().toLowerCase());
  if (!found) throw new BadRequestException(`${car.model} ${car.variant} does not come in ${wanted.trim()}. Choose a colour from the list`);
  return found;
}
