import type { Lead } from '@prisma/client';
import { lineOf } from '../common/reporting';
import type { Work } from './work.service';

/**
 * The salesperson's own team leader and sales manager. If they have no sales
 * manager for this kind of car, every sales manager who handles it is used.
 */
export async function bosses(w: Work, lead: Pick<Lead, 'assignedToId' | 'vehicleType' | 'branchId'>): Promise<string[]> {
  const everyone = new Map((await w.tx.user.findMany()).map((u) => [u.id, u]));
  const sales = everyone.get(lead.assignedToId);
  const line = sales ? lineOf(sales, everyone) : null;
  const role = lead.vehicleType === 'EV' ? 'EV_MANAGER' : 'PV_MANAGER';
  const managers = line?.sm && everyone.get(line.sm.id)?.role === role ? [line.sm] : await w.usersWithRole([role], lead.branchId);
  return [line?.tl?.id ?? '', ...managers.map((m) => m.id)].filter(Boolean);
}

/** The nearest person whose limit covers the discount; the GM if nobody's does. */
export async function approvers(w: Work, lead: Pick<Lead, 'assignedToId' | 'vehicleType' | 'branchId'>, amount: number, askerId: string): Promise<string[]> {
  const people = await w.tx.user.findMany({ where: { id: { in: await bosses(w, lead) }, status: 'ACTIVE' } });
  const able = people.filter((p) => p.id !== askerId && Number(p.discountCap ?? 0) >= amount);
  const leader = able.find((p) => p.role === 'TL');
  if (leader) return [leader.id];
  if (able.length > 0) return able.map((p) => p.id);
  return (await w.usersWithRole(['GM', 'OWNER'])).map((g) => g.id);
}
