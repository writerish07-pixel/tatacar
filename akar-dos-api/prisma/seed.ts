/**
 * AKAR DOS — database seed (Milestone 1 foundation).
 *
 * Creates: organization, branch, departments, the RBAC permission matrix and
 * the owner's login, whose password comes from SEED_PASSWORD. With SEED_DEMO=1
 * it also creates one login for every desk, to try the app out.
 *
 * Idempotent: re-running upserts by natural key (salesTeamId, branch code,
 * config key) so it is safe in dev and CI.
 */
import 'dotenv/config';
import { PrismaClient, UserRole, VehicleType } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcryptjs';

const BCRYPT_COST = 12;

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

interface SeedUser {
  salesTeamId: string;
  name: string;
  role: UserRole;
  vehicleType?: VehicleType;
  hierarchyLevel: number;
}

/** One login per desk with made-up names. Created only with SEED_DEMO=1. */
const DEMO_USERS: SeedUser[] = [
  { salesTeamId: 'PV_MANAGER_01', name: 'PV Manager', role: UserRole.PV_MANAGER, vehicleType: VehicleType.PV, hierarchyLevel: 2 },
  { salesTeamId: 'SALES_02', name: 'Second Consultant', role: UserRole.SALES, hierarchyLevel: 5 },
  { salesTeamId: 'INSURANCE_01', name: 'Insurance Desk', role: UserRole.INSURANCE_EXEC, hierarchyLevel: 4 },
  { salesTeamId: 'RTO_01', name: 'Registration Desk', role: UserRole.RTO_EXEC, hierarchyLevel: 4 },
  { salesTeamId: 'CRM_01', name: 'Customer Relations', role: UserRole.CRM_EXEC, hierarchyLevel: 4 },
  { salesTeamId: 'GM_01', name: 'General Manager', role: UserRole.GM, hierarchyLevel: 1 },
  { salesTeamId: 'RECEPTION_01', name: 'Reception Desk', role: UserRole.RECEPTION, hierarchyLevel: 4 },
  { salesTeamId: 'EV_MANAGER_01', name: 'EV Manager', role: UserRole.EV_MANAGER, vehicleType: VehicleType.EV, hierarchyLevel: 2 },
  { salesTeamId: 'TL_01', name: 'Team Leader', role: UserRole.TL, hierarchyLevel: 3 },
  { salesTeamId: 'SALES_01', name: 'Sales Consultant', role: UserRole.SALES, hierarchyLevel: 5 },
  { salesTeamId: 'CASHIER_MANAGER_01', name: 'Cashier Manager', role: UserRole.CASHIER_MANAGER, hierarchyLevel: 3 },
  { salesTeamId: 'ACCOUNTS_MANAGER_01', name: 'Accounts Manager', role: UserRole.ACCOUNTS_MANAGER, hierarchyLevel: 3 },
  { salesTeamId: 'FIN_MANAGER_01', name: 'Finance Manager', role: UserRole.FINANCE_MANAGER, hierarchyLevel: 3 },
  { salesTeamId: 'ACCESSORIES_MANAGER_01', name: 'Accessories Manager', role: UserRole.ACCESSORIES_MANAGER, hierarchyLevel: 3 },
  { salesTeamId: 'PDI_MANAGER_01', name: 'PDI Manager', role: UserRole.PDI_MANAGER, hierarchyLevel: 3 },
  { salesTeamId: 'TD_COORDINATOR_01', name: 'Test Drive Coordinator', role: UserRole.TD_COORDINATOR, hierarchyLevel: 4 },
];

// Resource-level RBAC matrix (docs/03 §6.2, docs/04 §3). Action-level
// authorization for workflow commands lives in common/action-policy.ts.
type Scope = 'ALL' | 'BRANCH' | 'TEAM' | 'OWN' | 'NONE';
interface PermSpec {
  resource: string;
  action: string;
  roles: Partial<Record<UserRole, Scope>>;
}

const PERMISSIONS: PermSpec[] = [
  {
    resource: 'user',
    action: 'READ',
    roles: { OWNER: 'ALL', GM: 'ALL', EV_MANAGER: 'BRANCH', PV_MANAGER: 'BRANCH', TL: 'TEAM', SALES: 'OWN' },
  },
  {
    resource: 'user',
    action: 'CREATE',
    roles: { OWNER: 'ALL', GM: 'ALL' },
  },
  {
    resource: 'user',
    action: 'UPDATE',
    roles: { OWNER: 'ALL', GM: 'ALL' },
  },
  {
    resource: 'permission',
    action: 'READ',
    roles: { OWNER: 'ALL', GM: 'ALL' },
  },
  {
    resource: 'audit',
    action: 'READ',
    roles: { OWNER: 'ALL', GM: 'ALL' },
  },
  {
    resource: 'task',
    action: 'READ',
    roles: {
      OWNER: 'ALL', GM: 'ALL', EV_MANAGER: 'BRANCH', PV_MANAGER: 'BRANCH', TL: 'TEAM',
      SALES: 'OWN', RECEPTION: 'OWN', FINANCE_MANAGER: 'OWN', CASHIER_MANAGER: 'OWN',
      ACCOUNTS_MANAGER: 'OWN', ACCESSORIES_MANAGER: 'OWN', PDI_MANAGER: 'OWN', TD_COORDINATOR: 'OWN',
      INSURANCE_EXEC: 'OWN', RTO_EXEC: 'OWN', CRM_EXEC: 'OWN',
    },
  },
  {
    resource: 'notification',
    action: 'READ',
    roles: {
      OWNER: 'OWN', GM: 'OWN', EV_MANAGER: 'OWN', PV_MANAGER: 'OWN', TL: 'OWN',
      SALES: 'OWN', RECEPTION: 'OWN', FINANCE_MANAGER: 'OWN', CASHIER_MANAGER: 'OWN',
      ACCOUNTS_MANAGER: 'OWN', ACCESSORIES_MANAGER: 'OWN', PDI_MANAGER: 'OWN', TD_COORDINATOR: 'OWN',
      INSURANCE_EXEC: 'OWN', RTO_EXEC: 'OWN', CRM_EXEC: 'OWN',
    },
  },
];

async function main(): Promise<void> {
  const password = process.env.SEED_PASSWORD ?? '';
  if (password.length < 10) {
    throw new Error('Set SEED_PASSWORD (at least 10 characters) for the first login');
  }
  const demo = process.env.SEED_DEMO === '1';
  if (demo && process.env.NODE_ENV === 'production') {
    throw new Error('SEED_DEMO is for trying the app out, not for the live system');
  }
  const users: SeedUser[] = [
    { salesTeamId: 'OWNER_01', name: 'Owner', role: UserRole.OWNER, hierarchyLevel: 1 },
    ...(demo ? DEMO_USERS : []),
  ];
  console.log('Seeding AKAR DOS (Milestone 1 foundation)…');

  const org = await prisma.organization.upsert({
    where: { id: '00000000-0000-0000-0000-000000000001' },
    update: { name: 'AKAR Motors', gstin: process.env.DEALER_GSTIN || null, address: 'Jaipur, Rajasthan, India' },
    create: {
      id: '00000000-0000-0000-0000-000000000001',
      name: 'AKAR Motors',
      gstin: process.env.DEALER_GSTIN || null,
      address: 'Jaipur, Rajasthan, India',
    },
  });

  const branch = await prisma.branch.upsert({
    where: { code: 'JAIPUR_MAIN' },
    update: { name: 'Jaipur Main', organizationId: org.id },
    create: { name: 'Jaipur Main', code: 'JAIPUR_MAIN', organizationId: org.id, address: 'Jaipur, Rajasthan' },
  });

  const departmentCodes = ['SALES', 'FINANCE', 'CASHIER', 'ACCOUNTS', 'ACCESSORIES', 'PDI', 'RECEPTION'];
  for (const code of departmentCodes) {
    await prisma.department.upsert({
      where: { branchId_code: { branchId: branch.id, code } },
      update: { name: code },
      create: { branchId: branch.id, code, name: code },
    });
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  for (const u of users) {
    await prisma.user.upsert({
      where: { salesTeamId: u.salesTeamId },
      // Never overwrite a person the dealer has since changed.
      update: {},
      create: {
        salesTeamId: u.salesTeamId,
        passwordHash,
        name: u.name,
        role: u.role,
        branchId: branch.id,
        vehicleType: u.vehicleType ?? VehicleType.ALL,
        hierarchyLevel: u.hierarchyLevel,
      },
    });
  }

  let permCount = 0;
  for (const spec of PERMISSIONS) {
    for (const [role, scope] of Object.entries(spec.roles)) {
      await prisma.permission.upsert({
        where: { role_resource_action: { role: role as UserRole, resource: spec.resource, action: spec.action } },
        update: { scope: scope as Scope },
        create: { role: role as UserRole, resource: spec.resource, action: spec.action, scope: scope as Scope },
      });
      permCount++;
    }
  }

  if (demo) {
    const demoId = async (salesTeamId: string) => (await prisma.user.findUniqueOrThrow({ where: { salesTeamId } })).id;
    const leader = { id: await demoId('TL_01') };
    await prisma.user.updateMany({ where: { salesTeamId: { in: ['PV_MANAGER_01', 'EV_MANAGER_01'] } }, data: { managerId: await demoId('GM_01') } });
    await prisma.user.updateMany({ where: { salesTeamId: 'TL_01' }, data: { managerId: await demoId('PV_MANAGER_01') } });
    await prisma.user.updateMany({ where: { salesTeamId: { in: ['SALES_01', 'SALES_02'] } }, data: { teamLeaderId: leader.id } });
  }

  console.log(`Seed complete: 1 org, 1 branch, ${departmentCodes.length} departments, ${users.length} users, ${permCount} permissions.`);
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(() => {
    void prisma.$disconnect();
  });
