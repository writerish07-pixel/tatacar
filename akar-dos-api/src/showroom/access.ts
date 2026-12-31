import type { Prisma, UserRole } from '@prisma/client';
import type { AuthenticatedUser } from '../common/types';

export const MANAGERS: UserRole[] = ['OWNER', 'GM', 'EV_MANAGER', 'PV_MANAGER'];
export const SALES_SIDE: UserRole[] = [...MANAGERS, 'TL', 'SALES'];
export const BOSS: UserRole[] = ['OWNER', 'GM'];

export const isBoss = (u: { role: UserRole }): boolean => BOSS.includes(u.role);

/** Customer papers are for the desks that need them; the cashier sees payment proofs only. */
export function documentKindsFor(role: UserRole): 'ALL' | 'PROOF' | 'NONE' {
  if ([...SALES_SIDE, 'ACCOUNTS_MANAGER', 'FINANCE_MANAGER', 'INSURANCE_EXEC', 'RTO_EXEC'].includes(role)) return 'ALL';
  return role === 'CASHIER_MANAGER' ? 'PROOF' : 'NONE';
}

/** PAN, GST number and date of birth go only to the desks that see the customer's papers. */
export function detailsFor(user: { role: UserRole }, details: Prisma.JsonValue): Record<string, string> {
  const all = { ...(details as Record<string, string> | null) };
  if (documentKindsFor(user.role) !== 'ALL') for (const k of ['pan', 'gstin', 'dob']) delete all[k];
  return all;
}

/** Which enquiries a person may see. */
export function leadScope(user: Pick<AuthenticatedUser, 'id' | 'role'>): Prisma.LeadWhereInput {
  switch (user.role) {
    case 'SALES':
      return { assignedToId: user.id };
    case 'TL':
      return { OR: [{ assignedToId: user.id }, { assignedTo: { teamLeaderId: user.id } }] };
    case 'EV_MANAGER':
      return { vehicleType: 'EV' };
    case 'PV_MANAGER':
      return { vehicleType: { not: 'EV' } };
    default:
      return {};
  }
}

export const bookingScope = (user: Pick<AuthenticatedUser, 'id' | 'role'>): Prisma.BookingWhereInput => ({ lead: leadScope(user) });
