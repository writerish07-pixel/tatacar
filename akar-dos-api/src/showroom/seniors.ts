import type { Lead, Prisma, User } from '@prisma/client';
import { isBoss } from './access';
import { lineOf } from '../common/reporting';
import type { Work } from './work.service';

/**
 * The salesperson's own team leader and sales manager. If they have no sales
 * manager for this kind of car, every sales manager who handles it is used.
 */
export async function bosses(w: Work, lead: Pick<Lead, 'assignedToId' | 'vehicleType' | 'branchId'>): Promise<string[]> {
  const everyone = new Map((await w.tx.user.findMany()).map((u) => [u.id, u]));
  const sales = everyone.get(lead.assignedToId);
  // Nobody is over the owner or GM, so their own customers are not reported to the sales managers.
  if (sales && isBoss(sales)) return [];
  const line = sales ? lineOf(sales, everyone) : null;
  const role = lead.vehicleType === 'EV' ? 'EV_MANAGER' : 'PV_MANAGER';
  const managers = line?.sm && everyone.get(line.sm.id)?.role === role ? [line.sm] : await w.usersWithRole([role], lead.branchId);
  return [line?.tl?.id ?? '', ...managers.map((m) => m.id)].filter(Boolean);
}

/** Extra discount each post may give on one car, from the price list. Used for people without a limit of their own in Staff. */
export interface CarLimits { sales?: number | null; leader?: number | null; manager?: number | null }

export function limitOf(person: Pick<User, 'role' | 'discountCap'>, limits: CarLimits | Prisma.JsonValue): number {
  if (isBoss(person)) return Infinity;
  const own = Number(person.discountCap ?? 0);
  if (own > 0) return own;
  const car = (limits ?? {}) as CarLimits;
  const forPost = person.role === 'SALES' ? car.sales : person.role === 'TL' ? car.leader : person.role === 'EV_MANAGER' || person.role === 'PV_MANAGER' ? car.manager : null;
  return forPost ?? 0;
}

/** The nearest person whose limit covers the discount; the GM if nobody's does. */
export async function approvers(w: Work, lead: Pick<Lead, 'assignedToId' | 'vehicleType' | 'branchId'>, amount: number, askerId: string, limits: Prisma.JsonValue): Promise<string[]> {
  const people = await w.tx.user.findMany({ where: { id: { in: await bosses(w, lead) }, status: 'ACTIVE' } });
  const able = people.filter((p) => p.id !== askerId && limitOf(p, limits) >= amount);
  const leader = able.find((p) => p.role === 'TL');
  if (leader) return [leader.id];
  if (able.length > 0) return able.map((p) => p.id);
  return (await w.usersWithRole(['GM', 'OWNER'])).map((g) => g.id);
}
