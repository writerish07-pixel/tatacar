import type { StepStatus, UserRole } from '@prisma/client';

/**
 * The booking-to-delivery flow as a dependency graph. A step opens when
 * everything it needs is finished, so departments work in parallel where they
 * can and are told the moment it is their turn. Pure: no database.
 */
export interface StepField {
  name: string;
  label: string;
  type: 'text' | 'number' | 'check';
  required: boolean;
  pattern?: string;
  hint?: string;
}

export interface StepDef {
  code: string;
  label: string;
  roles: UserRole[];
  needs: string[];
  /** Finished by the system from facts (car allotted, money verified), never by a button. */
  auto?: boolean;
  loanOnly?: boolean;
  fields: StepField[];
}

const check = (name: string, label: string): StepField => ({ name, label, type: 'check', required: true });
const text = (name: string, label: string, extra: Partial<StepField> = {}): StepField => ({
  name,
  label,
  type: 'text',
  required: true,
  ...extra,
});
const noDues = [check('noDues', 'Nothing is pending from our side')];

const BEFORE_DELIVERY: StepDef[] = [
  {
    code: 'DOCUMENTS',
    label: 'Customer documents',
    roles: ['SALES', 'TL'],
    needs: [],
    fields: [
      text('nameOnPapers', 'Full name for invoice and RC'),
      text('pan', 'PAN', { required: false, pattern: '^[A-Z]{5}[0-9]{4}[A-Z]$', hint: 'Like ABCDE1234F' }),
      text('gstin', 'GST number, if a company', { required: false }),
      check('termsAccepted', 'Customer accepted the booking and cancellation terms'),
    ],
  },
  { code: 'APPROVAL', label: 'Price approved', roles: [], needs: ['DOCUMENTS'], auto: true, fields: [] },
  { code: 'BOOKING_PROOF', label: 'Booking payment proof', roles: ['SALES'], needs: ['APPROVAL'], auto: true, fields: [] },
  { code: 'ACCESSORY_ORDER', label: 'Accessories chosen', roles: ['ACCESSORIES_MANAGER'], needs: ['APPROVAL'], fields: [] },
  { code: 'ALLOTMENT', label: 'Car allotted', roles: [], needs: ['BOOKING_PROOF'], auto: true, fields: [] },
  {
    code: 'LOAN',
    label: 'Loan approved',
    roles: ['FINANCE_MANAGER'],
    needs: ['APPROVAL'],
    loanOnly: true,
    fields: [
      text('bank', 'Bank'),
      { name: 'loanAmount', label: 'Loan amount', type: 'number', required: true },
      text('deliveryOrderNo', 'Delivery order number'),
    ],
  },
  {
    code: 'PDI',
    label: 'Pre-delivery inspection',
    roles: ['PDI_MANAGER'],
    needs: ['ALLOTMENT'],
    fields: [
      check('vin', 'Chassis number matches the booking'),
      check('body', 'Body, paint and glass have no damage'),
      check('tyres', 'Tyres, spare and pressure'),
      check('electricals', 'Lights, battery, screen and all electricals'),
      check('fluids', 'Fluids, or battery charge for an EV'),
      check('kit', 'Tool kit, both keys and manuals'),
      { name: 'odometer', label: 'Odometer (km)', type: 'number', required: true },
    ],
  },
  {
    code: 'FULL_PAYMENT',
    label: 'Full payment verified',
    roles: ['CASHIER_MANAGER', 'ACCOUNTS_MANAGER'],
    needs: ['ALLOTMENT', 'ACCESSORY_ORDER', 'LOAN'],
    auto: true,
    fields: [],
  },
  {
    code: 'INVOICE',
    label: 'Invoice',
    roles: ['ACCOUNTS_MANAGER'],
    needs: ['DOCUMENTS', 'PDI', 'FULL_PAYMENT'],
    fields: [
      text('invoiceNo', 'Invoice number'),
      { name: 'invoiceAmount', label: 'Invoice total', type: 'number', required: true },
    ],
  },
  {
    code: 'INSURANCE',
    label: 'Insurance',
    roles: ['INSURANCE_EXEC'],
    needs: ['INVOICE'],
    fields: [
      text('insurer', 'Insurance company'),
      text('policyNo', 'Policy number'),
      check('customerChose', 'Customer was shown options and chose this insurer'),
    ],
  },
  {
    code: 'REGISTRATION',
    label: 'Registration and plates',
    roles: ['RTO_EXEC'],
    needs: ['INSURANCE'],
    fields: [
      text('applicationNo', 'Vahan application number'),
      text('registrationNo', 'Registration number'),
      text('fastag', 'FASTag number', { required: false }),
      check('platesFitted', 'High-security plates fitted'),
    ],
  },
  {
    code: 'ACCESSORY_FIT',
    label: 'Accessories fitted',
    roles: ['ACCESSORIES_MANAGER'],
    needs: ['ACCESSORY_ORDER', 'PDI', 'FULL_PAYMENT'],
    fields: [check('fitted', 'Every item on the list is fitted'), check('checked', 'Fitting quality checked')],
  },
  {
    code: 'FINAL_CHECK',
    label: 'Final check',
    roles: ['PDI_MANAGER'],
    needs: ['ACCESSORY_FIT', 'REGISTRATION'],
    fields: [
      check('clean', 'Car washed and cleaned'),
      check('accessories', 'Accessories match the bill'),
      check('fuel', 'Fuel or charge is enough for the customer to go home'),
      check('papers', 'Invoice, insurance and registration papers are ready'),
    ],
  },
];

const noc = (code: string, label: string, role: UserRole, loanOnly = false): StepDef => ({
  code: `NOC_${code}`,
  label: `No dues: ${label}`,
  roles: code === 'SALES' ? [role, 'TL'] : [role],
  needs: ['FINAL_CHECK'],
  loanOnly,
  fields: noDues,
});

const CLEARANCES: StepDef[] = [
  noc('SALES', 'Sales', 'SALES'),
  noc('CASHIER', 'Cashier', 'CASHIER_MANAGER'),
  noc('ACCOUNTS', 'Accounts', 'ACCOUNTS_MANAGER'),
  noc('FINANCE', 'Finance', 'FINANCE_MANAGER', true),
  noc('ACCESSORIES', 'Accessories', 'ACCESSORIES_MANAGER'),
  noc('PDI', 'PDI', 'PDI_MANAGER'),
  noc('INSURANCE', 'Insurance', 'INSURANCE_EXEC'),
  noc('REGISTRATION', 'Registration', 'RTO_EXEC'),
];

/** Listed so that every step comes after the ones it needs. */
export const STEPS: StepDef[] = [
  ...BEFORE_DELIVERY,
  ...CLEARANCES,
  {
    code: 'DELIVERY',
    label: 'Gate pass and delivery',
    roles: ['GM', 'OWNER'],
    needs: CLEARANCES.map((c) => c.code),
    fields: [
      text('receivedBy', 'Car handed to'),
      check('keys', 'Both keys handed over'),
      check('explained', 'Features, warranty and first service explained'),
    ],
  },
  {
    code: 'FEEDBACK',
    label: 'Feedback call',
    roles: ['CRM_EXEC'],
    needs: ['DELIVERY'],
    fields: [
      { name: 'score', label: 'Customer score, 1 to 5', type: 'number', required: true },
      text('remark', 'What the customer said'),
    ],
  },
];

export const STEP_BY_CODE = new Map(STEPS.map((s) => [s.code, s]));

export interface StepFacts {
  loan: boolean;
  /** The price was within the salesperson's limit, or a senior has approved it. */
  approved: boolean;
  /** Some money is recorded and Accounts has not rejected it. */
  proofGiven: boolean;
  carAllotted: boolean;
  fullyPaid: boolean;
  /** False once Accessories confirmed the customer wants none. */
  hasAccessories: boolean;
}

/** Recomputes every step from the current state and the facts. */
export function resolveSteps(current: Record<string, StepStatus>, facts: StepFacts): Record<string, StepStatus> {
  const next: Record<string, StepStatus> = {};
  const finished = (code: string): boolean => next[code] === 'DONE' || next[code] === 'SKIPPED';

  for (const step of STEPS) {
    if (step.loanOnly && !facts.loan) {
      next[step.code] = 'SKIPPED';
    } else if (!step.needs.every(finished)) {
      next[step.code] = 'LOCKED';
    } else if (step.code === 'APPROVAL') {
      next[step.code] = facts.approved ? 'DONE' : 'READY';
    } else if (step.code === 'BOOKING_PROOF') {
      next[step.code] = facts.proofGiven ? 'DONE' : 'READY';
    } else if (step.code === 'ALLOTMENT') {
      next[step.code] = facts.carAllotted ? 'DONE' : 'READY';
    } else if (step.code === 'FULL_PAYMENT') {
      next[step.code] = facts.fullyPaid ? 'DONE' : 'READY';
    } else if (step.code === 'ACCESSORY_FIT' && !facts.hasAccessories) {
      next[step.code] = 'SKIPPED';
    } else {
      next[step.code] = current[step.code] === 'DONE' ? 'DONE' : 'READY';
    }
  }
  return next;
}

/** Returns a message when the submitted form is not acceptable, else null. */
export function validateStepData(def: StepDef, data: Record<string, unknown>): string | null {
  for (const f of def.fields) {
    const v = data[f.name];
    if (f.type === 'check') {
      if (f.required && v !== true) return `Please confirm: ${f.label}`;
    } else if (f.type === 'number') {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return `${f.label} must be a number`;
    } else {
      const s = typeof v === 'string' ? v.trim() : '';
      if (!s) {
        if (f.required) return `${f.label} is required`;
      } else if (s.length > 300) {
        return `${f.label} is too long`;
      } else if (f.pattern && !new RegExp(f.pattern).test(s)) {
        return `${f.label} is not valid. ${f.hint ?? ''}`.trim();
      }
    }
  }
  return null;
}

/** Keeps only the fields the step declares. */
export function cleanStepData(def: StepDef, data: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const f of def.fields) {
    const v = data[f.name];
    if (typeof v === 'string') out[f.name] = v.trim();
    else if (typeof v === 'number' || typeof v === 'boolean') out[f.name] = v;
  }
  return out;
}
