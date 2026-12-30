import type { User, UserRole } from '@prisma/client';

/** Sales managers: one for EV, one for PV. */
export const SALES_MANAGERS: UserRole[] = ['EV_MANAGER', 'PV_MANAGER'];

/** Who each sales post may report to, nearest first. A post nobody holds is simply skipped. */
export const SENIORS: Partial<Record<UserRole, UserRole[]>> = {
  SALES: ['TL', ...SALES_MANAGERS, 'GM'],
  TL: [...SALES_MANAGERS, 'GM'],
  EV_MANAGER: ['GM'],
  PV_MANAGER: ['GM'],
};

type Senior = Pick<User, 'id' | 'role' | 'status'>;
export interface Place { teamLeaderId: string | null; managerId: string | null }

/** Where to store the senior, or null when this role cannot report to that person. */
export function placeUnder(role: UserRole, senior: Senior | null): Place | null {
  if (!senior || senior.status !== 'ACTIVE' || !SENIORS[role]?.includes(senior.role)) return null;
  return senior.role === 'TL' ? { teamLeaderId: senior.id, managerId: null } : { teamLeaderId: null, managerId: senior.id };
}

type Member = Pick<User, 'id' | 'name' | 'role' | 'status' | 'teamLeaderId' | 'managerId'>;
export interface Named { id: string; name: string }
export interface ReportingLine { tl: Named | null; sm: Named | null; gm: Named | null }

/** The seniors above a person, themselves included when they hold one of these posts. */
export function lineOf(person: Member, byId: Map<string, Member>): ReportingLine {
  const line: ReportingLine = { tl: null, sm: null, gm: null };
  let at: Member | undefined = person;
  for (let hops = 0; at && hops < 5; hops++) {
    const post = at.role === 'TL' ? 'tl' : SALES_MANAGERS.includes(at.role) ? 'sm' : at.role === 'GM' ? 'gm' : null;
    if (post && at.status === 'ACTIVE') line[post] ??= { id: at.id, name: at.name };
    at = byId.get(at.teamLeaderId ?? at.managerId ?? '');
  }
  return line;
}
