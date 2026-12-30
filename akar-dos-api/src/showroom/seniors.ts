import type { Lead } from '@prisma/client';
import type { Work } from './work.service';

/** Team leader and the EV or PV manager for a customer. */
export async function bosses(w: Work, lead: Pick<Lead, 'assignedToId' | 'vehicleType' | 'branchId'>): Promise<string[]> {
  const sales = await w.tx.user.findUnique({ where: { id: lead.assignedToId } });
  const managers = await w.usersWithRole([lead.vehicleType === 'EV' ? 'EV_MANAGER' : 'PV_MANAGER'], lead.branchId);
  return [sales?.teamLeaderId ?? '', ...managers.map((m) => m.id)].filter(Boolean);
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
