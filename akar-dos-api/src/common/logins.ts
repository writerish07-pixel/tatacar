import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { UserRole } from '@prisma/client';

/** A Login ID as it is stored: capitals, and _ where a person writes a space or a dash. */
export const loginIdOf = (typed: string): string => typed.trim().toUpperCase().replace(/[\s-]+/g, '_');
export const LOGIN_ID = /^[A-Z0-9_]{3,64}$/;
export const LOGIN_ID_RULE = 'Login ID needs at least 3 characters: only letters, digits and _';

/** What is wrong with a new password, or nothing. A space cannot be seen, so it is not allowed. */
export function passwordProblem(p: string): string {
  if (/\s/.test(p)) return 'A password cannot have a space in it';
  if (p.length < 8) return 'Password must have at least 8 characters';
  return p.length > 72 ? 'Password can have at most 72 characters' : '';
}

const trimmed = (fix: (s: string) => string) => Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? fix(value) : value));
export const IsLoginId = () => applyDecorators(trimmed(loginIdOf), IsString(), Matches(LOGIN_ID, { message: LOGIN_ID_RULE }));
/** Spaces around a password come from copying it. */
export const IsNewPassword = () =>
  applyDecorators(
    trimmed((s) => s.trim()),
    IsString(),
    Matches(/^\S*$/, { message: passwordProblem(' ') }),
    MinLength(8, { message: passwordProblem('') }),
    MaxLength(72, { message: passwordProblem('x'.repeat(73)) }),
  );

/** Jobs as the app and the Excel files name them, in the order of the showroom. */
export const JOBS: Record<UserRole, string> = {
  OWNER: 'Owner', GM: 'General Manager', EV_MANAGER: 'Sales Manager (EV)', PV_MANAGER: 'Sales Manager (PV)', TL: 'Team Leader', SALES: 'Sales consultant', RECEPTION: 'Reception',
  TD_COORDINATOR: 'Test drive coordinator', CASHIER_MANAGER: 'Cashier Manager', ACCOUNTS_MANAGER: 'Accounts Manager', FINANCE_MANAGER: 'Finance Manager', ACCESSORIES_MANAGER: 'Accessories Manager',
  PDI_MANAGER: 'PDI Manager', INSURANCE_EXEC: 'Insurance desk', RTO_EXEC: 'Registration desk', CRM_EXEC: 'Customer relations',
};
