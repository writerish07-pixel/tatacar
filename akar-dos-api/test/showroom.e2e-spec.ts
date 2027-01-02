import '../src/timezone';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Workbook } from 'exceljs';
import { madeUpLetter } from './letter-fixture';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ControlService } from '../src/showroom/control.service';

const PASSWORD = process.env.SEED_PASSWORD ?? '';
const RUN = Date.now().toString(36).toUpperCase();
const CAR = `Test 1${RUN}`;
const DAY = 86400000;

/** Follows real customers through the showroom, one login per desk. */
describe('Showroom journey (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let mobile = 6000000000 + (Date.now() % 1000000000);

  const call = async (who: string, method: 'get' | 'post' | 'patch', path: string, body?: object) => {
    const r = request(app.getHttpServer())[method](`/api/v1${path}`).set('Authorization', `Bearer ${tokens[who]}`);
    return body ? r.send(body) : r;
  };
  const ok = async (who: string, method: 'get' | 'post' | 'patch', path: string, body?: object) => {
    const res = await call(who, method, path, body);
    if (res.status >= 300) throw new Error(`${who} ${method} ${path} → ${res.status} ${JSON.stringify(res.body.error)}`);
    return res.body.data;
  };
  const refuse = async (status: number, who: string, method: 'get' | 'post' | 'patch', path: string, body?: object) => {
    const res = await call(who, method, path, body);
    expect([path, res.status, res.body.error?.message]).toEqual([path, status, expect.any(String)]);
    return res.body.error.message as string;
  };
  const tasksOf = async (who: string, entityId: string) => {
    const w = await ok(who, 'get', '/tasks/my-work');
    return [...w.actionRequired, ...w.overdue, ...w.dueToday].filter((t) => t.entityId === entityId).map((t) => t.type as string);
  };

  const newLead = async (over: object = {}) =>
    ok('RECEPTION', 'post', '/leads', { name: `Customer ${mobile}`, mobile: String(mobile++), source: 'Walk-in', model: CAR, fuel: 'Petrol', consent: true, assignedToId: ids.SALES, ...over });
  const priceId = async () => (await prisma.priceListItem.findFirstOrThrow({ where: { model: CAR, variant: 'XZ' } })).id;
  const quoteBody = async (over: object = {}) => ({ priceListId: await priceId(), colour: 'White', chosenCodes: [], additionalDiscount: 0, accessoryIds: [], ...over });
  const newBooking = async (over: object = {}, book: object = {}) => {
    const lead = await newLead();
    const q = await ok('SALES', 'post', `/leads/${lead.id}/quotations`, await quoteBody(over));
    const b = await ok('SALES', 'post', '/bookings', { quotationId: q.id, purchaseMode: 'OWN_FUNDS', ...book });
    return { leadId: lead.id as string, id: b.id as string, total: q.total as number, quotationId: q.id as string };
  };
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const send = (who: string, path: string, fields: Record<string, string>, file: Buffer | null = PNG) => {
    const q = request(app.getHttpServer()).post(`/api/v1${path}`).set('Authorization', `Bearer ${tokens[who]}`);
    for (const [k, v] of Object.entries(fields)) void q.field(k, v);
    return file ? q.attach('file', file, 'photo.png') : q;
  };
  const DOCS = { nameOnPapers: 'Test Buyer', pan: 'ABCDE1234F', termsAccepted: true };
  const papers = async (b: { leadId: string; id: string }) => {
    for (const kind of ['PAN card', 'Address proof']) expect((await send('SALES', `/leads/${b.leadId}/documents`, { kind })).status).toBe(201);
    await step('SALES', b.id, 'DOCUMENTS', DOCS);
  };
  /** A booking whose papers are in and whose price is fine: ready for money. */
  const readyBooking = async (over: object = {}, book: object = {}) => {
    const b = await newBooking(over, book);
    await papers(b);
    return b;
  };
  const pay = async (id: string, amount: number, mode = 'BANK') => {
    const p = await ok('CASHIER', 'post', `/bookings/${id}/payments`, { amount, mode, reference: `REF${mobile++}` });
    await ok('ACCOUNTS', 'post', `/payments/${p.id}/decision`, { approve: true });
    return p;
  };
  const booking = (id: string, who = 'GM') => ok(who, 'get', `/bookings/${id}`);
  const step = (who: string, id: string, code: string, data: object = {}) => ok(who, 'post', `/bookings/${id}/steps/${code}`, { data });
  const stock = (rows: object[]) => ok('GM', 'post', '/import/stock', { rows });
  const unit = (vin: string, date: string, over: object = {}) => ({ 'Chassis No.': `${RUN}${vin}`, Model: CAR, Fuel: 'Petrol', Variant: 'XZ', Color: 'White', Year: 2026, 'Stock Date': date, ...over });
  const statuses = async (id: string) => Object.fromEntries((await booking(id)).steps.map((s: { code: string; status: string }) => [s.code, s.status]));

  beforeAll(async () => {
    process.env.DISABLE_THROTTLE = '1';
    process.env.DISABLE_REMINDERS = '1';
    const ref = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = ref.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    prisma = app.get(PrismaService);
    await app.listen(0);
    const logins: Record<string, string> = {
      GM: 'GM_01', RECEPTION: 'RECEPTION_01', TL: 'TL_01', SALES: 'SALES_01', SALES2: 'SALES_02', EV: 'EV_MANAGER_01', PV: 'PV_MANAGER_01', CASHIER: 'CASHIER_MANAGER_01',
      ACCOUNTS: 'ACCOUNTS_MANAGER_01', FINANCE: 'FIN_MANAGER_01', ACCESSORIES: 'ACCESSORIES_MANAGER_01', PDI: 'PDI_MANAGER_01', DRIVES: 'TD_COORDINATOR_01', INSURANCE: 'INSURANCE_01', RTO: 'RTO_01', CRM: 'CRM_01',
    };
    await Promise.all(
      Object.entries(logins).map(async ([k, userId]) => {
        const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ userId, password: PASSWORD });
        tokens[k] = res.body.data.accessToken;
        ids[k] = res.body.data.user.id;
      }),
    );
    const prices = await ok('GM', 'post', '/import/prices', {
      rows: [
        { Model: CAR, Fuel: 'Petrol', Variant: 'XZ', Year: 2026, 'Ex-Showroom': '8,00,000', Colours: 'White, Queue Blue, Race Red, Journey Grey, Reopen Black, Nobody Has This', 'Discount: Consumer': 20000, 'Charge: Road tax': 70000, 'Optional: Extended warranty': 10000 },
        { Model: CAR, Fuel: 'Petrol', Variant: 'XM', Year: 2026, 'Ex-Showroom': 'abc' },
      ],
    });
    expect(prices).toMatchObject({ added: 1, updated: 0, errors: [{ row: 3, message: 'Ex-showroom price is not a number' }] });
    await ok('GM', 'post', '/import/accessories', { rows: [{ Name: `Mats ${RUN}`, Price: 2500 }, { Name: `Cover ${RUN}`, Price: 4000 }] });
    await ok('GM', 'patch', '/settings', { values: { cashLimit: 200000, panAbove: 500000, cancellationCharge: 3000, deliverOnBankOrder: false, bookingDocuments: 'PAN card, address proof' } });
  }, 30000);

  afterAll(async () => {
    await app.close();
  });

  it('shows each salesperson the customers on their own pipeline', async () => {
    const lead = await newLead();
    const pipe = await ok('SALES', 'get', '/dashboard/pipeline');
    expect(pipe.stages.map((s: { key: string }) => s.key)).toEqual(['NEW', 'CONTACTED', 'TEST_DRIVEN', 'QUOTED', 'BOOKED', 'DELIVERED', 'LOST']);
    expect(pipe.stages.find((s: { key: string }) => s.key === 'NEW').to).toBe('#/leads/view/new');
    expect(pipe.work.find((w: { label: string; count: number }) => w.label === 'Call first')).toMatchObject({ to: '#/leads/view/first', count: expect.any(Number) });
    expect(pipe.work.find((w: { label: string }) => w.label === 'Call first').count).toBeGreaterThan(0);
    const first = await ok('SALES', 'get', `/leads?view=first&q=${lead.number}`);
    expect(first.map((r: { id: string }) => r.id)).toContain(lead.id);
    expect(pipe.next.every((r: { why: string }) => r.why.length > 0)).toBe(true);
    const other = await ok('SALES2', 'get', '/dashboard/pipeline');
    expect(other.next.some((r: { id: string }) => r.id === lead.id)).toBe(false);
    const listed = await ok('SALES', 'get', `/leads?view=new&q=${lead.number}`);
    expect(listed.map((r: { id: string }) => r.id)).toContain(lead.id);
    await refuse(403, 'CASHIER', 'get', '/dashboard/pipeline');
  });

  it('gives a walk-in to a salesperson, blocks duplicates and keeps customers private', async () => {
    const lead = await newLead();
    expect(await tasksOf('SALES', lead.id)).toEqual(['FIRST_CONTACT']);
    const { mobile: number } = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(await refuse(409, 'RECEPTION', 'post', '/leads', { name: 'Again', mobile: number, source: 'Walk-in', model: CAR, fuel: 'Petrol', consent: true })).toContain('Sales Consultant');

    await refuse(404, 'SALES2', 'get', `/leads/${lead.id}`);
    await refuse(404, 'EV', 'get', `/leads/${lead.id}`);
    await refuse(404, 'SALES2', 'post', `/leads/${lead.id}/lost`, { reason: 'stealing' });
    await refuse(403, 'CASHIER', 'get', '/leads');
    for (const who of ['TL', 'PV', 'GM']) await ok(who, 'get', `/leads/${lead.id}`);

    await ok('SALES', 'post', `/leads/${lead.id}/follow-up`, { type: 'VISIT', note: 'Likes the car', nextFollowUpAt: new Date(Date.now() + 3 * DAY).toISOString(), grade: 'HOT' });
    expect(await tasksOf('SALES', lead.id)).toEqual(['FOLLOW_UP']);
    await refuse(400, 'SALES', 'post', `/leads/${lead.id}/follow-up`, { type: 'CALL', note: 'Backdated', nextFollowUpAt: new Date(Date.now() - DAY).toISOString() });
  });

  it('creates only one enquiry when reception presses save twice', async () => {
    const body = { name: 'Twice', mobile: String(mobile++), source: 'Walk-in', model: CAR, fuel: 'petrol', consent: true };
    const res = await Promise.all([1, 2, 3].map(() => call('RECEPTION', 'post', '/leads', body)));
    expect(res.map((r) => r.status).sort()).toEqual([201, 409, 409]);
  });

  it('runs a test drive with a waiting list, a slot clash and odometer checks', async () => {
    const a = await newLead();
    const b = await newLead();
    const first = await ok('SALES', 'post', `/leads/${a.id}/test-drive`, {});
    const second = await ok('SALES', 'post', `/leads/${b.id}/test-drive`, {});
    expect(first.status).toBe('WAITLISTED');
    await stock([unit('DEMO1', '01/06/2026', { Status: 'Demo' })]);
    expect(await tasksOf('DRIVES', first.id)).toEqual(['PREPARE_DRIVE']);
    const demo = await prisma.inventoryUnit.findUniqueOrThrow({ where: { vin: `${RUN}DEMO1` } });
    const at = new Date(Date.now() + 3600000).toISOString();
    const both = await Promise.all([first, second].map((d) => call('DRIVES', 'post', `/test-drives/${d.id}/schedule`, { unitId: demo.id, scheduledAt: at })));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    // Whoever is ready first gets the car; the other must wait for it.
    const ready = await Promise.all([first, second].map((d) => call('DRIVES', 'post', `/test-drives/${d.id}/ready`, { unitId: demo.id })));
    expect(ready.map((r) => r.status).sort()).toEqual([201, 409]);
    const won = ready[0].status === 201 ? { drive: first, lead: a, other: second } : { drive: second, lead: b, other: first };
    expect(await tasksOf('SALES', won.drive.id)).toEqual(['GIVE_DRIVE']);
    expect((await ok('SALES2', 'get', '/test-drives')).drives.map((d: { id: string }) => d.id)).not.toContain(won.drive.id);
    const out = { licenceNo: 'RJ1420200001234', kmOut: 100 };
    await refuse(404, 'SALES2', 'post', `/test-drives/${won.drive.id}/out`, out);
    await refuse(409, 'SALES', 'post', `/test-drives/${won.other.id}/out`, out);
    await ok('SALES', 'post', `/test-drives/${won.drive.id}/out`, out);
    await refuse(400, 'SALES', 'post', `/test-drives/${won.drive.id}/in`, { kmIn: 90, feedback: 'Good' });
    await ok('SALES', 'post', `/test-drives/${won.drive.id}/in`, { kmIn: 112, feedback: 'Smooth' });
    expect(await tasksOf('SALES', won.lead.id)).toContain('MAKE_QUOTATION');
    await ok('DRIVES', 'post', `/test-drives/${won.other.id}/ready`, { unitId: demo.id });
  });

  it('books from the saved quotation, takes papers, then sends extra discount to the right senior', async () => {
    const lead = await newLead();
    const { mobile: number } = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    const q = await ok('SALES', 'post', `/leads/${lead.id}/quotations`, await quoteBody({ chosenCodes: ['DISCOUNT:CONSUMER'], additionalDiscount: 5000 }));
    expect(q).toMatchObject({ status: 'PENDING_APPROVAL', total: 845000 });
    const found = await ok('SALES', 'get', `/quotations?q=${number}`);
    expect(found.map((x: { id: string }) => x.id)).toEqual([q.id]);
    expect(await ok('SALES2', 'get', `/quotations?q=${number}`)).toEqual([]);
    await refuse(409, 'GM', 'post', `/quotations/${q.id}/decision`, { approve: true });

    const b = { ...(await ok('SALES', 'post', '/bookings', { quotationId: q.id, purchaseMode: 'OWN_FUNDS' })), leadId: lead.id };
    expect(await refuse(400, 'SALES', 'post', `/bookings/${b.id}/steps/DOCUMENTS`, { data: DOCS })).toContain('PAN card, address proof');
    await refuse(409, 'GM', 'post', `/quotations/${q.id}/decision`, { approve: true });
    expect(await tasksOf('GM', q.id)).toEqual([]);
    await papers(b);
    expect(await tasksOf('GM', q.id)).toEqual(['APPROVE_QUOTE']);
    expect((await send('SALES', `/bookings/${b.id}/proof`, { amount: '5000', mode: 'UPI', reference: `EARLY${RUN}` })).status).toBe(409);
    await refuse(403, 'SALES', 'post', `/quotations/${q.id}/decision`, { approve: true });
    await refuse(403, 'TL', 'post', `/quotations/${q.id}/decision`, { approve: true });
    await refuse(400, 'GM', 'post', `/quotations/${q.id}/decision`, { approve: false });
    await ok('GM', 'post', `/quotations/${q.id}/decision`, { approve: false, note: 'Too much' });
    expect((await booking(b.id)).status).toBe('CANCELLED');
    expect(await tasksOf('GM', q.id)).toEqual([]);
    expect(await tasksOf('SALES', lead.id)).toContain('MAKE_QUOTATION');

    // Quoted again, booked again: the papers are still there, and the team leader may approve this one.
    await ok('GM', 'patch', `/users/${ids.TL}`, { discountCap: 6000 });
    const q2 = await ok('SALES', 'post', `/leads/${lead.id}/quotations`, await quoteBody({ additionalDiscount: 4000 }));
    await refuse(409, 'SALES', 'post', '/bookings', { quotationId: q.id, purchaseMode: 'OWN_FUNDS' });
    const b2 = await ok('SALES', 'post', '/bookings', { quotationId: q2.id, purchaseMode: 'OWN_FUNDS' });
    await step('SALES', b2.id, 'DOCUMENTS', DOCS);
    expect(await tasksOf('TL', q2.id)).toEqual(['APPROVE_QUOTE']);
    expect(await tasksOf('GM', q2.id)).toEqual([]);
    const twice = await Promise.all([1, 2].map(() => call('TL', 'post', `/quotations/${q2.id}/decision`, { approve: true })));
    expect(twice.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await tasksOf('SALES', b2.id)).toEqual(['BOOKING_PROOF']);
    await ok('GM', 'patch', `/users/${ids.TL}`, { discountCap: 0 });
  });

  it('takes the payment proof with its photo, and lets Accounts confirm or reject it', async () => {
    const b = await readyBooking();
    const good = { amount: '11000', mode: 'UPI', reference: `PROOF${RUN}` };
    expect((await send('SALES', `/bookings/${b.id}/proof`, good, null)).status).toBe(400);
    expect((await send('SALES', `/bookings/${b.id}/proof`, good, Buffer.from('<html><script>alert(1)</script>'))).status).toBe(400);
    expect((await booking(b.id)).payments).toEqual([]);
    expect((await send('SALES2', `/bookings/${b.id}/proof`, good)).status).toBe(404);
    const saved = await send('SALES', `/bookings/${b.id}/proof`, good);
    expect(saved.status).toBe(201);
    expect((await statuses(b.id)).BOOKING_PROOF).toBe('DONE');
    const id = saved.body.data.id as string;
    const row = (await ok('ACCOUNTS', 'get', '/money')).pending.find((p: { id: string }) => p.id === id);
    const file = await ok('ACCOUNTS', 'get', `/documents/${row.proof.id}`);
    expect(Buffer.from(file.base64, 'base64').equals(PNG)).toBe(true);
    await ok('ACCOUNTS', 'post', `/payments/${id}/decision`, { approve: false, note: 'Not in bank' });
    expect((await statuses(b.id)).BOOKING_PROOF).toBe('READY');
    expect(await tasksOf('SALES', b.id)).toEqual(['BOOKING_PROOF']);
    const again = await send('SALES', `/bookings/${b.id}/proof`, good);
    await refuse(403, 'SALES', 'post', `/payments/${again.body.data.id}/decision`, { approve: true });
    await ok('ACCOUNTS', 'post', `/payments/${again.body.data.id}/decision`, { approve: true });
    expect((await booking(b.id)).paid).toBe(11000);
  });

  it('shows customer papers only to the desks that need them', async () => {
    const b = await readyBooking();
    const [doc] = (await booking(b.id, 'SALES')).documents;
    for (const who of ['SALES', 'ACCOUNTS', 'INSURANCE', 'RTO', 'FINANCE', 'GM']) await ok(who, 'get', `/documents/${doc.id}`);
    for (const who of ['SALES2', 'EV', 'CASHIER']) await refuse(404, who, 'get', `/documents/${doc.id}`);
    for (const who of ['PDI', 'ACCESSORIES', 'RECEPTION', 'CRM']) await refuse(403, who, 'get', `/documents/${doc.id}`);
    expect((await booking(b.id, 'PDI')).documents).toEqual([]);
    expect((await ok('RECEPTION', 'get', `/leads/${b.leadId}`)).documents).toEqual([]);
    const remove = await request(app.getHttpServer()).delete(`/api/v1/documents/${doc.id}`).set('Authorization', `Bearer ${tokens.SALES}`);
    expect(remove.status).toBe(409);
    expect(await prisma.auditLog.count({ where: { entityId: doc.id, event: 'document.viewed' } })).toBe(6);
  });

  it('gives every desk its own dashboard', async () => {
    for (const who of Object.keys(tokens)) {
      const tiles = await ok(who, 'get', '/dashboard');
      expect([who, tiles.length > 0]).toEqual([who, true]);
    }
  });

  it('protects the money: two people, real balance, cash limit, one receipt per reference', async () => {
    const b = await readyBooking();
    await refuse(403, 'SALES', 'post', `/bookings/${b.id}/payments`, { amount: 100, mode: 'CASH' });
    expect(await refuse(400, 'CASHIER', 'post', `/bookings/${b.id}/payments`, { amount: 200000, mode: 'CASH' })).toContain('below');
    await refuse(400, 'CASHIER', 'post', `/bookings/${b.id}/payments`, { amount: 900000, mode: 'BANK', reference: `BIG${RUN}` });
    await refuse(400, 'CASHIER', 'post', `/bookings/${b.id}/payments`, { amount: 100, mode: 'UPI' });
    const twice = await Promise.all([1, 2].map(() => call('CASHIER', 'post', `/bookings/${b.id}/payments`, { amount: 100000, mode: 'CASH' })));
    expect(twice.map((r) => r.status).sort()).toEqual([201, 400]);
    const p = await ok('CASHIER', 'post', `/bookings/${b.id}/payments`, { amount: 11000, mode: 'UPI', reference: `utr${RUN}` });
    await refuse(409, 'CASHIER', 'post', `/bookings/${b.id}/payments`, { amount: 11000, mode: 'UPI', reference: `UTR${RUN}` });
    await refuse(403, 'CASHIER', 'post', `/payments/${p.id}/decision`, { approve: true });
    const g = await ok('GM', 'post', `/bookings/${b.id}/payments`, { amount: 500, mode: 'CARD', reference: `C${RUN}` });
    await refuse(403, 'GM', 'post', `/payments/${g.id}/decision`, { approve: true });
    const decided = await Promise.all([1, 2].map(() => call('ACCOUNTS', 'post', `/payments/${p.id}/decision`, { approve: true })));
    expect(decided.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await booking(b.id)).paid).toBe(11000);
  });

  it('allots the oldest car to the first to pay, never the same car twice, and passes a freed car on', async () => {
    const colour = 'Queue Blue';
    const [a, b, c] = [await readyBooking({ colour }), await readyBooking({ colour }), await readyBooking({ colour })];
    await pay(a.id, 5000);
    await pay(b.id, 5000);
    expect((await booking(b.id)).queuePlace).toBe(2);
    await stock([unit('NEWER', '15/11/2026', { Color: colour }), unit('OLDER', '15/08/2026', { Color: 'QUEUE BLUE' })]);
    // Both arrived in one upload, so the oldest goes to the first in the queue.
    expect((await booking(a.id)).unit.vin).toBe(`${RUN}OLDER`);
    expect((await booking(b.id)).unit.vin).toBe(`${RUN}NEWER`);
    await pay(c.id, 5000);
    expect((await booking(c.id)).unit).toBeNull();

    const bad = await stock([unit('OLDER', '15/08/2026', { Color: 'Red' })]);
    expect(bad.errors[0].message).toContain('already allocated');
    await refuse(400, 'GM', 'post', `/stock/${(await booking(a.id)).unit.id}/status`, { status: 'AVAILABLE', reason: 'free it' });

    await ok('SALES', 'post', `/bookings/${a.id}/cancel`, { reason: 'Changed mind' });
    await refuse(403, 'SALES', 'post', `/bookings/${a.id}/cancel/decision`, { approve: true });
    const done = await ok('PV', 'post', `/bookings/${a.id}/cancel/decision`, { approve: true });
    expect(done.refundDue).toBe(2000);
    expect((await booking(c.id)).unit.vin).toBe(`${RUN}OLDER`);
    expect(await tasksOf('ACCOUNTS', a.id)).toEqual(['REFUND']);
    await ok('ACCOUNTS', 'post', `/bookings/${a.id}/refund`, { reference: 'NEFT1' });
    await refuse(409, 'ACCOUNTS', 'post', `/bookings/${a.id}/refund`, { reference: 'NEFT2' });
  });

  it('gives one free car to exactly one of many bookings paid at the same moment', async () => {
    const colour = 'Race Red';
    await stock([unit('RACE', '01/09/2026', { Color: colour })]);
    const all = await Promise.all([1, 2, 3, 4].map(() => readyBooking({ colour })));
    const slips = await Promise.all(all.map((b) => ok('CASHIER', 'post', `/bookings/${b.id}/payments`, { amount: 5000, mode: 'BANK', reference: `R${mobile++}` })));
    const res = await Promise.all(slips.map((p) => call('ACCOUNTS', 'post', `/payments/${p.id}/decision`, { approve: true })));
    expect(res.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    const cars = await Promise.all(all.map(async (b) => (await booking(b.id)).unit?.vin ?? null));
    expect(cars.filter(Boolean)).toEqual([`${RUN}RACE`]);
  });

  it('takes a car bought on loan from booking to delivery, one desk at a time', async () => {
    const colour = 'Journey Grey';
    await stock([unit('JOURNEY', '01/10/2026', { Color: colour })]);
    const mats = await prisma.accessory.findFirstOrThrow({ where: { name: `Mats ${RUN}` } });
    const cover = await prisma.accessory.findFirstOrThrow({ where: { name: `Cover ${RUN}` } });
    const b = await newBooking({ colour, accessoryIds: [mats.id] }, { purchaseMode: 'LOAN' });
    expect(await tasksOf('ACCESSORIES', b.id)).toEqual([]);
    for (const kind of ['PAN card', 'Address proof']) await send('SALES', `/leads/${b.leadId}/documents`, { kind });
    expect(await refuse(400, 'SALES', 'post', `/bookings/${b.id}/steps/DOCUMENTS`, { data: { ...DOCS, pan: '' } })).toContain('PAN');
    await refuse(403, 'PDI', 'post', `/bookings/${b.id}/steps/DOCUMENTS`, { data: DOCS });
    await refuse(404, 'SALES2', 'post', `/bookings/${b.id}/steps/DOCUMENTS`, { data: DOCS });
    await step('SALES', b.id, 'DOCUMENTS', DOCS);
    expect(await tasksOf('ACCESSORIES', b.id)).toEqual(['ACCESSORY_ORDER']);
    await pay(b.id, 11000);
    expect(await tasksOf('PDI', b.id)).toEqual(['PDI']);

    const pan = (d: { steps: Array<{ code: string; data: { pan?: string } }> }) => d.steps.find((s) => s.code === 'DOCUMENTS')?.data.pan;
    expect(pan(await booking(b.id, 'ACCOUNTS'))).toBe('ABCDE1234F');
    expect(pan(await booking(b.id, 'PDI'))).toBeUndefined();

    await ok('ACCESSORIES', 'post', `/bookings/${b.id}/accessories`, { accessoryIds: [mats.id, cover.id] });
    await step('ACCESSORIES', b.id, 'ACCESSORY_ORDER');
    await refuse(409, 'SALES', 'post', `/bookings/${b.id}/accessories`, { accessoryIds: [] });
    const total = b.total + 4000;
    expect((await booking(b.id)).total).toBe(total);

    await refuse(400, 'FINANCE', 'post', `/bookings/${b.id}/steps/LOAN`, { data: { bank: 'Bank', loanAmount: 9999999, deliveryOrderNo: 'DO1' } });
    await step('FINANCE', b.id, 'LOAN', { bank: 'Bank', loanAmount: 600000, deliveryOrderNo: 'DO1' });
    await step('PDI', b.id, 'PDI', { vin: true, body: true, tyres: true, electricals: true, fluids: true, kit: true, odometer: 9 });
    await refuse(409, 'ACCOUNTS', 'post', `/bookings/${b.id}/steps/INVOICE`, { data: { invoiceNo: 'I1', invoiceAmount: 1 } });
    await refuse(403, 'GM', 'post', `/bookings/${b.id}/steps/FULL_PAYMENT`, { data: {} });
    await pay(b.id, 600000, 'LOAN');
    await pay(b.id, total - 611000);

    await step('ACCOUNTS', b.id, 'INVOICE', { invoiceNo: 'I1', invoiceAmount: 800000 });
    await step('ACCESSORIES', b.id, 'ACCESSORY_FIT', { fitted: true, checked: true });
    await step('INSURANCE', b.id, 'INSURANCE', { insurer: 'Insurer', policyNo: 'P1', customerChose: true });
    await step('RTO', b.id, 'REGISTRATION', { applicationNo: 'A1', registrationNo: 'RJ14AB1234', platesFitted: true });
    await step('PDI', b.id, 'FINAL_CHECK', { clean: true, accessories: true, fuel: true, papers: true });
    const delivery = { receivedBy: 'Test Buyer', keys: true, explained: true };
    const desks = { SALES: 'SALES', CASHIER: 'CASHIER', ACCOUNTS: 'ACCOUNTS', FINANCE: 'FINANCE', ACCESSORIES: 'ACCESSORIES', PDI: 'PDI', INSURANCE: 'INSURANCE', RTO: 'REGISTRATION' };
    // All eight desks press at the same moment.
    await refuse(409, 'GM', 'post', `/bookings/${b.id}/steps/DELIVERY`, { data: delivery });
    await Promise.all(Object.entries(desks).map(([who, code]) => step(who, b.id, `NOC_${code}`, { noDues: true })));
    expect(await tasksOf('GM', b.id)).toEqual(['DELIVERY']);
    await refuse(403, 'SALES', 'post', `/bookings/${b.id}/steps/DELIVERY`, { data: delivery });
    await step('GM', b.id, 'DELIVERY', delivery);

    const after = await booking(b.id);
    expect([after.status, after.unit.status, after.balance]).toEqual(['DELIVERED', 'DELIVERED', 0]);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: b.leadId } })).stage).toBe('DELIVERED');
    await step('CRM', b.id, 'FEEDBACK', { score: 5, remark: 'Happy' });
    await refuse(409, 'SALES', 'post', `/bookings/${b.id}/cancel`, { reason: 'too late' });
    const trail = await prisma.auditLog.count({ where: { entityId: b.id } });
    expect(trail).toBeGreaterThan(15);
  });

  it('makes later desks repeat their work when an inspection is reopened', async () => {
    const colour = 'Reopen Black';
    await stock([unit('REOPEN', '01/10/2026', { Color: colour })]);
    const b = await readyBooking({ colour });
    await pay(b.id, b.total);
    await step('ACCESSORIES', b.id, 'ACCESSORY_ORDER');
    await step('PDI', b.id, 'PDI', { vin: true, body: true, tyres: true, electricals: true, fluids: true, kit: true, odometer: 9 });
    let s = await statuses(b.id);
    expect([s.LOAN, s.ACCESSORY_FIT, s.FULL_PAYMENT, s.INVOICE]).toEqual(['SKIPPED', 'SKIPPED', 'DONE', 'READY']);
    await refuse(403, 'SALES', 'post', `/bookings/${b.id}/steps/PDI/reopen`, { reason: 'scratch' });
    await refuse(409, 'SALES', 'post', `/bookings/${b.id}/colour`, { colour: 'White' });
    await ok('GM', 'post', `/bookings/${b.id}/steps/PDI/reopen`, { reason: 'Scratch found' });
    s = await statuses(b.id);
    expect([s.PDI, s.INVOICE]).toEqual(['READY', 'LOCKED']);
    expect(await tasksOf('ACCOUNTS', b.id)).toEqual([]);
    await ok('SALES', 'post', `/bookings/${b.id}/colour`, { colour: 'Nobody Has This' });
    expect((await booking(b.id)).unit).toBeNull();
    expect((await prisma.inventoryUnit.findUniqueOrThrow({ where: { vin: `${RUN}REOPEN` } })).status).toBe('AVAILABLE');
  });

  it('raises a hidden booking to the GM without warning the salesperson', async () => {
    const lead = await newLead();
    await ok('SALES', 'post', `/leads/${lead.id}/lost`, { reason: 'Not interested' });
    await prisma.lead.update({ where: { id: lead.id }, data: { createdAt: new Date(Date.now() - 30 * DAY) } });
    expect((await ok('CRM', 'get', '/checks')).due.map((l: { id: string }) => l.id)).toContain(lead.id);
    const { claim } = await ok('CRM', 'post', `/checks/${lead.id}`, { outcome: 'BOOKED_WITH_US', note: 'Paid 11,000 last week' });
    expect(claim).toBe(true);
    expect(await tasksOf('GM', lead.id)).toEqual(['HIDDEN_BOOKING']);
    for (const who of ['SALES', 'TL']) expect(await tasksOf(who, lead.id)).toEqual([]);
    for (const who of ['SALES', 'TL', 'PV', 'RECEPTION']) {
      expect(JSON.stringify(await ok(who, 'get', `/leads/${lead.id}`))).not.toMatch(/claim|CUSTOMER_CHECK|11,000/);
    }
    expect(JSON.stringify(await ok('GM', 'get', `/leads/${lead.id}`))).toContain('11,000');
    await refuse(403, 'SALES', 'get', '/checks');
    await ok('GM', 'post', `/checks/${lead.id}/close`, { reason: 'Booking made' });
  });

  it('links unknown bank money to a booking only once', async () => {
    const b = await readyBooking();
    const row = await ok('ACCOUNTS', 'post', '/money/unmatched', { amount: 7000, mode: 'BANK', reference: `UNK${RUN}`, receivedOn: '2026-12-01' });
    const res = await Promise.all([1, 2].map(() => call('CASHIER', 'post', `/money/unmatched/${row.id}/resolve`, { bookingId: b.id })));
    expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
    const { payments } = await booking(b.id);
    expect(payments.map((p: { amount: string; status: string }) => [Number(p.amount), p.status])).toEqual([[7000, 'RECEIVED']]);
  });

  it('chases late work once', async () => {
    const lead = await newLead();
    await prisma.lead.update({ where: { id: lead.id }, data: { nextFollowUpAt: new Date(Date.now() - 60000) } });
    const control = app.get(ControlService);
    await control.sweep();
    await control.sweep();
    const alerts = await prisma.notification.count({ where: { entityId: lead.id, targetUserId: ids.TL, type: 'ALERT' } });
    expect(alerts).toBe(1);
  });

  it('reports the funnel and hides it from salespeople', async () => {
    const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
    const r = await ok('GM', 'get', `/reports?from=${today}&to=${today}`);
    const row = r.byModel.find((m: { name: string }) => m.name === CAR);
    expect(row).toMatchObject({ drives: 1, delivered: 1 });
    expect(row.booked).toBeLessThanOrEqual(row.quoted);
    await refuse(403, 'SALES', 'get', `/reports?from=${today}&to=${today}`);
  });

  it('accepts only colours the variant comes in, spelled the dealer\'s way', async () => {
    const lead = await newLead();
    expect(await refuse(400, 'SALES', 'post', `/leads/${lead.id}/quotations`, await quoteBody({ colour: 'Purple' }))).toContain('does not come in Purple');
    const q = await ok('SALES', 'post', `/leads/${lead.id}/quotations`, await quoteBody({ colour: 'race red' }));
    expect((await prisma.quotation.findUniqueOrThrow({ where: { id: q.id } })).colour).toBe('Race Red');
    const b = await readyBooking();
    await refuse(400, 'SALES', 'post', `/bookings/${b.id}/colour`, { colour: 'Purple' });
    const item = (await ok('SALES', 'get', '/catalog')).prices.find((p: { model: string }) => p.model === CAR);
    expect(item.colours).toContain('Queue Blue');
    // Uploading prices again without the column keeps the colours.
    await ok('GM', 'post', '/import/prices', { rows: [{ Model: CAR, Fuel: 'Petrol', Variant: 'XZ', Year: 2026, 'Ex-Showroom': 800000, 'Discount: Consumer': 20000, 'Charge: Road tax': 70000, 'Optional: Extended warranty': 10000 }] });
    expect((await prisma.priceListItem.findUniqueOrThrow({ where: { id: item.id } })).colours).toHaveLength(6);
  });

  it('gives a login that works as it was handed over, and asks for an own password first', async () => {
    const id = `LOG_${RUN}`;
    const login = (userId: string, password: string) => request(app.getHttpServer()).post('/api/v1/auth/login').send({ userId, password });
    const enter = async (userId: string, password: string) => { const r = await login(userId, password); expect([r.status, r.body.error?.message]).toEqual([200, undefined]); tokens.NEW = r.body.data.accessToken; return r.body.data.user; };
    const { id: person } = await ok('GM', 'post', '/users', { salesTeamId: id, name: `Login ${RUN}`, password: ' first1234 ', role: 'RECEPTION' });
    try {
      // Copied with a space, small letters, a space or dash for _. Never a wildcard.
      for (const typed of [id, ` ${id.toLowerCase()} `, id.replace('_', ' '), id.replace('_', '-')]) await enter(typed, 'first1234 ');
      expect(await Promise.all([login(id.replace('_', '%'), 'first1234'), login('LOG_%', 'first1234'), login(id, 'First1234')]).then((all) => all.map((r) => r.status))).toEqual([401, 401, 401]);

      expect((await enter(id, 'first1234')).mustChangePassword).toBe(true);
      expect(await refuse(403, 'NEW', 'get', '/dashboard')).toBe('Choose your own password first');
      await refuse(400, 'NEW', 'post', '/auth/password', { next: 'first1234' });
      await refuse(400, 'NEW', 'post', '/auth/password', { next: 'with space' });
      const own = await ok('NEW', 'post', '/auth/password', { next: 'MyOwn#2030' });
      expect(own.user.mustChangePassword).toBe(false);
      tokens.NEW = own.accessToken;
      await ok('NEW', 'get', '/dashboard');
      await refuse(400, 'NEW', 'post', '/auth/password', { next: 'another123' }); // Now the old one is asked.
      expect((await login(id, 'first1234')).status).toBe(401);

      // The ID can be changed, but not to one in use. Only the owner and GM may.
      expect(await refuse(409, 'GM', 'patch', `/users/${person}`, { salesTeamId: 'SALES_01' })).toContain('already belongs to');
      await refuse(403, 'SALES', 'patch', `/users/${person}`, { salesTeamId: `HA_${RUN}` });
      expect((await ok('GM', 'patch', `/users/${person}`, { salesTeamId: `new-${RUN.toLowerCase()}`, password: 'second1234' })).salesTeamId).toBe(`NEW_${RUN}`);
      await refuse(403, 'NEW', 'get', '/dashboard');
      expect((await enter(`NEW_${RUN}`, 'second1234')).mustChangePassword).toBe(true);
      await ok('GM', 'patch', `/users/${person}`, { status: 'INACTIVE' });
      expect((await login(`NEW_${RUN}`, 'second1234')).body.error.message).toContain('switched off');
    } finally {
      await prisma.user.update({ where: { id: person }, data: { status: 'INACTIVE' } });
      delete tokens.NEW;
    }
  }, 30000); // Checking a password is slow on purpose.

  it('makes logins and adds people from Excel files', async () => {
    const sheet = async (kind: string, name: string) => {
      const wb = new Workbook();
      await wb.xlsx.load(Buffer.from((await ok('GM', 'get', `/templates/${kind}`)).base64, 'base64') as unknown as ArrayBuffer);
      return wb.getWorksheet(name)!;
    };
    const login = async (userId: string, password: string) => (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ userId, password })).body.data?.user;
    const [A, B] = [`XA_${RUN}`, `XB_${RUN}`];
    const empty = await sheet('newstaff', 'New staff');
    expect([empty.rowCount, (empty.getRow(1).values as string[]).slice(1)]).toEqual([1, ['Name', 'Job', 'Reports To', 'New Login ID', 'First Password', 'Sells', 'Discount Limit']]);
    const row = (Name: string, Job: string, to: string, login: string, more = {}) => ({ Name, Job, 'Reports To': to, 'New Login ID': login, 'First Password': 'excel1234', Sells: 'EV and PV', ...more });
    const rows = [
      row(`Lead ${RUN}`, 'Team Leader', 'PV_MANAGER_01 - PV Manager', A.toLowerCase()), row(`Seller ${RUN}`, 'Sales consultant', A, B, { 'Discount Limit': 4000, 'First Password': 12345678 }),
      row('Somebody', 'Sales consultant', A, 'SALES_01'), row('Short', 'Cashier Manager', '', `XC_${RUN}`, { 'First Password': 'abc' }), row('Spaces', 'Cashier Manager', '', `XD_${RUN}`, { 'First Password': 'abc  12345' }), row('Job', 'Driver', '', `XE_${RUN}`),
    ];
    try {
      const made = await ok('GM', 'post', '/import/newstaff', { rows });
      expect([made.added, made.errors.map((e: { row: number; message: string }) => `${e.row} ${e.message}`)]).toEqual([2, ['already belongs to', 'at least 8 characters', 'cannot have a space', 'Job must be one of'].map((m, i) => expect.stringMatching(new RegExp(`^${i + 4} .*${m}`)))]);
      expect(await login(B, '12345678')).toMatchObject({ role: 'SALES', mustChangePassword: true });

      // The file for people already there: names are fixed, two columns are open.
      const ws = await sheet('logins', 'Login IDs and passwords');
      expect((ws.getRow(1).values as string[]).slice(1)).toEqual(['Staff Name', 'Job', 'Reports To', 'Current Login ID', 'New Login ID', 'New Password']);
      const at = (ws.getColumn(4).values as string[]).indexOf(B);
      expect([1, 2, 3].map((c) => ws.getCell(at, c).value)).toEqual([`Seller ${RUN}`, 'Sales consultant', `Lead ${RUN}`]);
      expect([(ws as unknown as { sheetProtection: { sheet: boolean } }).sheetProtection.sheet, ws.getCell(at, 1).protection?.locked ?? true, ws.getCell(at, 5).protection.locked]).toEqual([true, true, false]);
      const fill = (now: string, id: string | null, pass: string | null) => ({ 'Staff Name': 'Ignored', Job: 'Owner', 'Reports To': '', 'Current Login ID': now, 'New Login ID': id, 'New Password': pass });
      const done = await ok('GM', 'post', '/import/logins', { rows: [fill(A, null, null), fill(B, `XZ_${RUN}`, 'bulk12345'), fill(A, 'SALES_01', null), fill('NOBODY_HERE', null, 'bulk12345'), fill('GM_01', null, 'bulk12345')] });
      expect([done.updated, done.errors.map((e: { row: number }) => e.row)]).toEqual([1, [4, 5, 6]]);
      expect([await login(B, 'bulk12345'), await login(`XZ_${RUN}`, '12345678')]).toEqual([undefined, undefined]);
      expect(await login(`XZ_${RUN}`, 'bulk12345')).toMatchObject({ name: `Seller ${RUN}`, role: 'SALES', mustChangePassword: true });

      // The whole staff file gives a password too, but never over one that a person chose.
      const staff = (pass: string) => ok('GM', 'post', '/import/staff', { rows: [{ 'Login ID': `XZ_${RUN}`, Name: `Seller ${RUN}`, Role: 'SALES', Password: pass }] });
      await staff('third12345');
      expect(await login(`XZ_${RUN}`, 'third12345')).toBeTruthy();
      await prisma.user.update({ where: { salesTeamId: `XZ_${RUN}` }, data: { mustChangePassword: false } });
      expect((await staff('fourth12345')).notes.join(' ')).toContain('password of their own');
      expect(await login(`XZ_${RUN}`, 'third12345')).toBeTruthy();
      await refuse(403, 'TL', 'post', '/import/logins', { rows: [fill('SALES_01', null, 'bulk12345')] });
      await refuse(403, 'TL', 'get', '/templates/logins');
    } finally {
      await prisma.user.updateMany({ where: { name: { in: [`Lead ${RUN}`, `Seller ${RUN}`] } }, data: { status: 'INACTIVE' } });
    }
  }, 30000); // Checking a password is slow on purpose.

  it('keeps the reporting line GM, sales manager, team leader, salesperson', async () => {
    const add = (id: string, role: string, reportsToId?: string) => ok('GM', 'post', '/users', { salesTeamId: `${id}${RUN}`.toUpperCase(), name: `${id} ${RUN}`, password: 'longenough1', role, reportsToId });
    const sm = await add('SM', 'PV_MANAGER', ids.GM);
    const tl = await add('TL', 'TL', sm.id);
    const one = await add('S1', 'SALES', tl.id);
    const two = await add('S2', 'SALES', sm.id);
    await refuse(400, 'GM', 'post', '/users', { salesTeamId: `BAD${RUN}`, name: 'Bad', password: 'longenough1', role: 'TL', reportsToId: one.id });
    await refuse(400, 'GM', 'patch', `/users/${sm.id}`, { reportsToId: tl.id });
    const staff = (await ok('RECEPTION', 'get', '/catalog')).staff;
    const seen = (id: string) => staff.find((s: { id: string }) => s.id === id);
    expect(seen(one.id)).toMatchObject({ tl: { id: tl.id }, sm: { id: sm.id }, gm: { id: ids.GM } });
    expect(seen(two.id)).toMatchObject({ tl: null, sm: { id: sm.id }, gm: { id: ids.GM } });

    // Taking turns stays inside the chosen team.
    const give = async (teamOfId: string) => (await ok('RECEPTION', 'post', '/leads', { name: 'Team Test', mobile: String(mobile++), source: 'Walk-in', model: CAR, fuel: 'Petrol', consent: true, teamOfId }));
    expect((await give(tl.id)).assignedTo).toBe(one.name);
    const lead = await give(sm.id);
    expect(lead.assignedTo).toBe(two.name);
    expect([(await give(sm.id)).assignedTo, (await give(sm.id)).assignedTo].sort()).toEqual([one.name, two.name]);

    // A salesperson straight under the manager: that manager approves, not other managers.
    const login = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ userId: `S2${RUN}`.toUpperCase(), password: 'longenough1' });
    tokens.TWO = login.body.data.accessToken;
    tokens.TWO = (await ok('TWO', 'post', '/auth/password', { next: 'longenough2' })).accessToken;
    await ok('GM', 'patch', `/users/${sm.id}`, { discountCap: 9000 });
    const q = await ok('TWO', 'post', `/leads/${lead.id}/quotations`, await quoteBody({ additionalDiscount: 3000 }));
    const b = await ok('TWO', 'post', '/bookings', { quotationId: q.id, purchaseMode: 'OWN_FUNDS' });
    for (const kind of ['PAN card', 'Address proof']) await send('TWO', `/leads/${lead.id}/documents`, { kind });
    await step('TWO', b.id, 'DOCUMENTS', DOCS);
    const asked = await prisma.task.findMany({ where: { type: 'APPROVE_QUOTE', entityId: q.id } });
    expect(asked.map((t) => t.assignedToId)).toEqual([sm.id]);

    expect(await refuse(409, 'GM', 'patch', `/users/${tl.id}`, { status: 'INACTIVE' })).toContain('report to');
    await refuse(409, 'GM', 'patch', `/users/${sm.id}`, { role: 'SALES' });
    // Leave the shared test database without extra people in turn.
    await prisma.user.updateMany({ where: { id: { in: [sm.id, tl.id, one.id, two.id] } }, data: { status: 'INACTIVE' } });
    delete tokens.TWO;
  });

  it('lets the GM keep a customer and quote without telling the sales team', async () => {
    const body = { name: 'Kept By GM', consent: true, mobile: String(mobile++), source: 'Walk-in', model: CAR, fuel: 'Petrol' };
    await refuse(400, 'RECEPTION', 'post', '/leads', { ...body, assignedToId: ids.RECEPTION });
    const lead = await ok('GM', 'post', '/leads', { ...body, assignedToId: ids.GM });
    const q = await ok('GM', 'post', `/leads/${lead.id}/quotations`, await quoteBody({ additionalDiscount: 50000 }));
    expect(q.status).toBe('APPROVED');
    expect(await tasksOf('SALES', lead.id)).toEqual([]);
    await refuse(404, 'SALES', 'get', `/leads/${lead.id}`);
    await ok('GM', 'post', `/leads/${lead.id}/lost`, { reason: 'Test' });
    // The records keep it; the open list does not. Others do not see it.
    const has = async (who: string, view: string) => (await ok(who, 'get', `/quotations?view=${view}&q=${body.mobile}`)).some((x: { id: string }) => x.id === q.id);
    expect([await has('GM', 'all'), await has('GM', 'today'), await has('GM', 'open'), await has('SALES', 'all')]).toEqual([true, true, false, false]);
    expect(await prisma.notification.count({ where: { entityId: lead.id, targetUserId: { not: ids.GM } } })).toBe(0);
  });

  it('quotes before the colour is chosen, and asks for it at booking', async () => {
    const lead = await newLead();
    const q = await ok('SALES', 'post', `/leads/${lead.id}/quotations`, await quoteBody({ colour: 'Not decided' }));
    expect(await refuse(400, 'SALES', 'post', '/bookings', { quotationId: q.id, purchaseMode: 'OWN_FUNDS' })).toContain('colour');
    await refuse(400, 'SALES', 'post', '/bookings', { quotationId: q.id, purchaseMode: 'OWN_FUNDS', colour: 'Pink Dots' });
    const b = await ok('SALES', 'post', '/bookings', { quotationId: q.id, purchaseMode: 'OWN_FUNDS', colour: 'race red' });
    expect((await booking(b.id)).colour).toBe('Race Red');
  });

  it('reads the dealer\'s own sheets and quotes by their rules', async () => {
    const car = `Safari 1${RUN}`;
    const row = {
      YEAR: '2026.0', PPL: car, Fuel: 'Diesel', Variant: `Safari Smart ${RUN}`, ESP: 1500000, CONSUMER: 10000, EXCHANGE: 25000, 'ADDITIONAL EXCHANGE': 5000, 'EXCHANGE SCRAP': 35000, MSME: 7000, SOLER: 9000, GRID: 0,
      RTO: 180000, 'BH RTO': 60000, 'Scrap RTO': 135000, TRC: 600, Insurance: 60000, RSA: 1, RTI: 4000, 'EW 1 Year': 12000, 'EW 2 Year': 20000, FastTag: 600, CA_Cap: 20000, TL_Cap: 0, AddDiscLim: 60000, DM: 75000, COD: 35000,
    };
    const up = await ok('GM', 'post', '/import/prices', { rows: [row, { ...row, Variant: `Test Smart ${RUN}` }, { ...row, PPL: CAR, Variant: 'Other', ESP: 900000 }, row] });
    expect(up.errors).toEqual([{ row: 3, message: `Test Smart ${RUN} is written under ${car}. Correct the model` }]);
    expect(up.notes.join()).toContain('written twice');
    expect(await ok('GM', 'post', '/import/colours', { rows: [{ Variant: row.Variant.toUpperCase(), Color_Name: 'PRISTIN_WHTE' }, { Variant: row.Variant, Color_Name: 'Royale_Blue' }] })).toMatchObject({ updated: 1, errors: [] });
    // Tata's stock sheet writes the model and the colour differently from the price list.
    const vin = `${RUN}SHEET1`;
    const sheet = { Manufacturing_YR: '2026', 'TM Invoice Date': '25-11-2026', 'Chasis No': vin, 'Engine No': `ENG${RUN}`, Model: 'Safari 2.0', Fuel: 'Diesel', 'Product Line': row.Variant, 'VC Color': 'PRISTIN_WHTE', Status: 'Available', 'Physical Status': 'In Transit' };
    await ok('GM', 'post', '/import/stock', { rows: [sheet, { ...sheet, 'Chasis No': `${RUN}SHEET2`, Status: 'Allocated', 'Physical Status': 'Received - OK' }] });
    expect(await prisma.inventoryUnit.findUniqueOrThrow({ where: { vin } })).toMatchObject({ model: car, colour: 'Pristine White', status: 'TRANSIT', engineNo: `ENG${RUN}` });
    expect((await prisma.inventoryUnit.findUniqueOrThrow({ where: { vin: `${RUN}SHEET2` } })).status).toBe('BLOCKED');

    const catalog = (await ok('SALES', 'get', '/catalog')).prices.find((p: { model: string }) => p.model === car);
    expect(catalog.colours).toEqual(['Pristine White', 'Royale Blue']);
    const lines = await ok('SALES', 'get', `/prices/${catalog.id}`);
    expect(JSON.stringify([catalog, lines])).not.toMatch(/cap|75000|60000,"DM/i);
    expect(lines.map((l: { code: string }) => l.code)).not.toContain('ADDON:RSA');
    await refuse(403, 'RECEPTION', 'get', `/prices/${catalog.id}`);

    const lead = await newLead();
    const body = (chosenCodes: string[], over: object = {}) => ({ priceListId: catalog.id, colour: 'pristine white', chosenCodes, additionalDiscount: 0, accessoryIds: [], ...over });
    const bad = async (codes: string[]) => refuse(400, 'SALES', 'post', '/quotations/preview', body(codes));
    expect(await bad([])).toContain('type of registration');
    expect(await bad(['RTO:NORMAL', 'RTO:BH'])).toContain('only one');
    expect(await bad(['RTO:NORMAL', 'DISCOUNT:EXCHANGE', 'DISCOUNT:EXCHANGE SCRAP'])).toContain('only one');
    expect(await bad(['RTO:NORMAL', 'DISCOUNT:MSME', 'DISCOUNT:SOLAR'])).toContain('only one');
    expect(await bad(['RTO:NORMAL', 'DISCOUNT:ADDITIONAL EXCHANGE'])).toContain('only with');
    expect(await bad(['RTO:NORMAL', 'ADDON:RTI'])).toContain('only with Insurance');
    expect(await bad(['RTO:NORMAL', 'RTO:COD'])).toContain('only with');

    const all = body(['DISCOUNT:CONSUMER', 'DISCOUNT:EXCHANGE', 'DISCOUNT:ADDITIONAL EXCHANGE', 'RTO:NORMAL', 'INSURANCE', 'ADDON:RTI', 'WARRANTY:2', 'COATING:TEFLON COATING'], { additionalDiscount: 15000, sss: 5000, finance: { by: 'SHOWROOM', bank: 'HDFC Bank', amount: 1000000, months: 60, rate: 9 } });
    // 15,00,000 less 60,000 is 14,40,000; TCS 14,400; then 1,80,000 + 60,000 + 4,000 + 20,000 + 15,000 + 600.
    expect(await ok('SALES', 'post', '/quotations/preview', all)).toMatchObject({ billingPrice: 1440000, tcs: 14400, total: 1734000, insuranceBy: 'DEALER', needsApproval: false });
    expect((await ok('SALES', 'post', '/quotations/preview', { ...all, sss: 5001 })).needsApproval).toBe(true);
    // The scrap certificate on a Safari comes out of the same money.
    expect(await ok('SALES', 'post', '/quotations/preview', body(['RTO:SCRAP', 'RTO:COD'], { additionalDiscount: 1 }))).toMatchObject({ needsApproval: true, insuranceBy: 'CUSTOMER' });

    const q = await ok('SALES', 'post', `/leads/${lead.id}/quotations`, { ...all, additionalDiscount: 55000 });
    expect(q.status).toBe('PENDING_APPROVAL');
    await ok('SALES', 'patch', `/leads/${lead.id}/details`, { pan: 'ABCDE1234F', city: 'Jaipur', guardian: 'Test Father', email: 'a@example.com' });
    await refuse(400, 'SALES', 'patch', `/leads/${lead.id}/details`, { pan: 'wrong' });
    await refuse(404, 'SALES2', 'patch', `/leads/${lead.id}/details`, { city: 'X' });
    await ok('SALES', 'patch', `/leads/${lead.id}/details`, { city: '' });
    const paper = await ok('SALES', 'get', `/quotations/${q.id}`);
    expect(paper).toMatchObject({ finance: { bank: 'HDFC Bank', months: 60 }, choices: { sss: 5000 }, lead: { email: 'a@example.com', details: { pan: 'ABCDE1234F', guardian: 'Test Father' } } });
    expect(paper.lead.details.city).toBeUndefined();
    expect((await ok('RECEPTION', 'get', `/leads/${lead.id}`)).details).toEqual({ guardian: 'Test Father' });
    for (const x of [paper, await ok('SALES', 'get', `/leads/${lead.id}`)]) expect(JSON.stringify(x)).not.toContain('"limits"');

    // 60,000 in all: the team leader has no limit on this car, the sales manager has exactly that much.
    const b = await ok('SALES', 'post', '/bookings', { quotationId: q.id, purchaseMode: 'LOAN', deliveryPlace: 'Vaishali Nagar', instructions: 'Ribbon' });
    await papers({ id: b.id, leadId: lead.id });
    expect(await tasksOf('PV', q.id)).toEqual(['APPROVE_QUOTE']);
    expect(await tasksOf('GM', q.id)).toEqual([]);
    await refuse(403, 'TL', 'post', `/quotations/${q.id}/decision`, { approve: true });
    await ok('PV', 'post', `/quotations/${q.id}/decision`, { approve: true });
    const saved = await booking(b.id, 'PDI');
    // 40,000 more discount than above, and so 400 less TCS.
    expect(saved).toMatchObject({ deliveryPlace: 'Vaishali Nagar', instructions: 'Ribbon', total: 1693600 });
    expect(saved.lead.details.pan).toBeUndefined();
    expect(JSON.stringify(await booking(b.id, 'SALES'))).not.toContain('"limits"');
  });

  it('takes the monthly price tab and the stock tab without losing schemes or promises', async () => {
    const car = { PPL: 'Safari', Variant: `SAFARI PURE Z${RUN}` };
    const send = (kind: string, row: object, full = false) => ok('GM', 'post', `/import/${kind}`, { rows: [row], full });
    const priceOf = async () => {
      const p = await prisma.priceListItem.findFirstOrThrow({ where: { variant: { equals: car.Variant, mode: 'insensitive' } } });
      return { p, amount: new Map((p.lines as Array<{ code: string; amount: number }>).map((l) => [l.code, l.amount])) };
    };
    await send('prices', { ...car, PPL: 'Safari 2.0', Fuel: 'Diesel', Year: 2026, ESP: 1500000, CONSUMER: 10000, RTO: 200000, 'Scrap RTO': 150000, 'BH RTO': 27000, Insurance: 50000, RSA: 800, 'Sales Limit': 5000 });
    await send('prices', { ...car, Fuel: 'DIESEL', Year: 2026, ESP: 1600000, 'RTO TOTAL': 240000, 'INS.': 55000, 'BH RTO': 55000, Accessories: 37000 });
    const { p, amount } = await priceOf();
    expect(p).toMatchObject({ model: 'Safari', fuel: 'Diesel' });
    expect([Number(p.exShowroom), Number(p.salesCap)]).toEqual([1600000, 5000]);
    expect([amount.get('DISCOUNT:CONSUMER'), amount.get('ADDON:RSA'), amount.get('RTO:NORMAL'), amount.get('RTO:SCRAP'), amount.get('INSURANCE'), amount.get('KIT')]).toEqual([10000, 800, 240000, 180000, 55000, 37000]);
    expect(amount.has('RTO:BH')).toBe(false);

    const vin = `HELD${RUN}`;
    const row = { 'MFG YR': 'MFG 2026', 'TM Invoice Date': '2026-10-01', 'Parent Product Line': 'Safari 2.0', 'Product Line': car.Variant, Chassis: vin, 'VC Color': 'DAYTONA_GREY', 'Physical Status': 'Received - OK', 'Customer Name': 'Promised Person', 'CA Name': 'RAVI', 'Date of booking': null };
    await send('stock', row);
    const unit = () => prisma.inventoryUnit.findUniqueOrThrow({ where: { vin } });
    expect(await unit()).toMatchObject({ status: 'BLOCKED', heldFor: 'Promised Person, by RAVI', model: 'Safari', fuel: 'Diesel' });
    const seen = async (who: Parameters<typeof ok>[0]) => (await ok(who, 'get', '/stock')).units.find((u: { vin: string }) => u.vin === vin).heldFor;
    expect([await seen('SALES'), await seen('TL')]).toEqual(['a customer', 'Promised Person, by RAVI']);
    await send('stock', { ...row, 'Customer Name': '.', 'CA Name': null });
    expect(await unit()).toMatchObject({ status: 'AVAILABLE', heldFor: null });
    const billed = await send('stock', { ...row, Chassis: `BB${vin}`, 'TM Invoice Date': 'BBND', 'MFG YR': null });
    expect(billed).toMatchObject({ added: 0, errors: [] });
  });

  it('updates by default and removes only when asked to replace', async () => {
    const car = { Model: CAR, Fuel: 'Petrol', Variant: `Keep ${RUN}`, Year: 2026 };
    const send = (kind: string, row: object, full = false) => ok('GM', 'post', `/import/${kind}`, { rows: [row], full });
    const now = async () => {
      const p = await prisma.priceListItem.findFirstOrThrow({ where: { model: CAR, variant: { equals: `Keep ${RUN}`, mode: 'insensitive' as const } } });
      return { esp: Number(p.exShowroom), cap: p.salesCap === null ? null : Number(p.salesCap), colours: p.colours, ...Object.fromEntries((p.lines as Array<{ code: string; amount: number }>).map((l) => [l.code, l.amount])) };
    };
    await send('prices', { ...car, ESP: 700000, CONSUMER: 10000, RTO: 60000, Insurance: 30000, RSA: 800, 'Charge: Handling': 500, 'Sales Limit': 3000, Colours: 'Red' });
    const note = await send('prices', { ...car, ESP: 710000, CONSUMER: null, RTO: 61000, Insurance: '', RSA: 0, 'Charge: Handling': null, 'Sales Limit': null, Colours: 'Blue' });
    expect(await now()).toEqual({ esp: 710000, cap: 3000, colours: ['Red', 'Blue'], 'DISCOUNT:CONSUMER': 10000, 'RTO:NORMAL': 61000, INSURANCE: 30000, 'CHARGE:HANDLING': 500 });
    expect(note.notes.join()).toContain('They were kept');
    await send('colours', { Variant: `Keep ${RUN}`, Color_Name: 'Green' });
    expect((await now()).colours).toEqual(['Red', 'Blue', 'Green']);

    const before = await ok('GM', 'get', '/settings');
    await send('coatings', { Coating: 'Wax', Price: 900 });
    await send('banks', { Bank: `Bank ${RUN}` });
    const after = await ok('GM', 'get', '/settings');
    expect(after.coatings).toBe(`${before.coatings}\nWax: 900`);
    expect(after.loanBanks).toBe(`${before.loanBanks}\nBank ${RUN}`);
    await ok('GM', 'patch', '/settings', { values: { coatings: before.coatings, loanBanks: before.loanBanks } });

    const vin = `KEEP${RUN}`;
    const unit = { ...car, 'Chassis No': vin, Colour: 'Red', 'Stock Date': '2026-12-01' };
    await send('stock', { ...unit, Status: 'Blocked', Location: 'Yard 2' });
    await send('stock', { ...unit, Colour: 'Blue', Location: '' });
    expect(await prisma.inventoryUnit.findUniqueOrThrow({ where: { vin } })).toMatchObject({ status: 'BLOCKED', location: 'Yard 2', colour: 'Blue' });

    const gaps = await ok('GM', 'get', '/missing');
    expect(gaps.find((g: { what: string }) => g.what.startsWith('Without discount limits')).items).not.toContain(`Keep ${RUN} 2026`);
    await refuse(403, 'SALES', 'get', '/missing');
    // Replace takes the row as it is.
    const others = await prisma.priceListItem.findMany({ where: { active: true }, select: { id: true } });
    const replaced = await send('prices', { ...car, ESP: 720000, CONSUMER: null, RTO: 61000, Insurance: null, 'Sales Limit': null }, true);
    expect(replaced.notes.join()).toContain('can no longer be quoted');
    expect(await now()).toEqual({ esp: 720000, cap: null, colours: ['Red', 'Blue', 'Green'], 'RTO:NORMAL': 61000 });
    expect(await prisma.priceListItem.count({ where: { active: true } })).toBe(1);
    await prisma.priceListItem.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { active: true } });
  });

  it('uses the discount limit set in Staff before the one of the car', async () => {
    const car = { Model: CAR, Fuel: 'Petrol', Variant: `Cap ${RUN}`, Year: 2026 };
    await ok('GM', 'post', '/import/prices', { rows: [{ ...car, ESP: 700000, 'Sales Limit': 3000, Colours: 'White' }] });
    const item = await prisma.priceListItem.findFirstOrThrow({ where: { variant: { equals: car.Variant, mode: 'insensitive' } } });
    const asks = async (additionalDiscount: number) => (await ok('SALES', 'post', '/quotations/preview', await quoteBody({ priceListId: item.id, additionalDiscount }))).needsApproval;
    await ok('GM', 'patch', `/users/${ids.SALES}`, { discountCap: 0 });
    expect([await asks(3000), await asks(3001)]).toEqual([false, true]);
    await ok('GM', 'patch', `/users/${ids.SALES}`, { discountCap: 8000 });
    expect([await asks(8000), await asks(8001)]).toEqual([false, true]);
    // An older staff file with 0 does not take the limit away.
    const file = await ok('GM', 'post', '/import/staff', { rows: [{ 'Login ID': 'SALES_01', Name: 'Sales Consultant', Role: 'SALES', 'Discount Limit': 0 }] });
    expect(file).toMatchObject({ updated: 1, errors: [] });
    expect(await asks(8000)).toBe(false);
    await ok('GM', 'patch', `/users/${ids.SALES}`, { discountCap: 0 });
  });

  it('takes a scheme letter: check, correct, use, and stop the carnival on its last day', async () => {
    const DAY = 86400000;
    const day = (n: number) => new Date(Date.now() + 5.5 * 3600000 + n * DAY);
    const iso = (n: number) => day(n).toISOString().slice(0, 10);
    const model = `Letter${RUN.replace(/\d/g, (d) => 'abcdefghij'[Number(d)])}`;
    // Cars of 2041, so that the letter changes nothing for the other tests.
    const car = (Variant: string, more: object = {}) => ({ Model: model, Fuel: 'Petrol', Variant, Year: 2041, ESP: 700000, Colours: 'White', ...more });
    await ok('GM', 'post', '/import/prices', { rows: [car('Pure 1.2', { CONSUMER: 99, 'RAS SUPPORT': 77, 'Discount: Festival': 55 }), car('Creative 1.2'), car('Smart 1.2', { CONSUMER: 88 })] });
    const items = await prisma.priceListItem.findMany({ where: { modelYear: 2041, variant: { in: ['Pure 1.2', 'Creative 1.2', 'Smart 1.2'] }, exShowroom: 700000 }, orderBy: { updatedAt: 'desc' }, take: 3 });
    const of = (name: string) => items.find((i) => i.variant.startsWith(name))!;
    const rows = [
      [model, 'Pure', '1,000', '2,000', '3,000', '4,000', '500', '700', '0', '7,700'],
      ['', 'Creative', '1,500', '0', '3,000', '4,000', '0', '0', '6,000', '7,500'],
    ];
    const pages = (from = -2) => JSON.stringify(madeUpLetter({ model, year: 2041, from: day(from), to: day(5), till: day(1), rows }));
    const PDF = Buffer.from('%PDF-1.7 made up');
    const post = (who: string, text: string, file = PDF) => send(who, '/scheme-letters', { pages: text, name: 'letter.pdf' }, file);
    expect((await post('SALES', pages())).status).toBe(403);
    expect((await post('GM', pages(), PNG)).status).toBe(400);
    expect((await post('GM', '[{"words":1}]')).status).toBe(400);

    const early = (await post('GM', pages(2))).body.data.id;
    expect(await refuse(409, 'GM', 'post', `/scheme-letters/${early}/apply`, { picks: [], keep: [] })).toContain('starts on');
    const { id } = (await post('GM', pages())).body.data;
    await refuse(404, 'GM', 'get', `/scheme-letters/${early}`); // One waiting letter of a kind.
    const view = await ok('GM', 'get', `/scheme-letters/${id}`);
    const rowOf = (variant: string) => view.cars.find((c: { id: string }) => c.id === of(variant).id).row;
    expect([view.from, view.to, rowOf('Smart'), view.rows.every((r: { addsUp: boolean }) => r.addsUp)]).toEqual([iso(-2), iso(5), '', true]);
    expect(view.others.map((o: { label: string }) => o.label)).toEqual(expect.arrayContaining(['RAS support', 'Festival']));
    expect(await ok('GM', 'post', `/scheme-letters/${id}/apply`, { picks: [{ id: of('Smart').id, row: rowOf('Pure') }], keep: ['DISCOUNT:FESTIVAL'] })).toEqual({ cars: 3 });
    try {
      const codes = async (variant: string) => ((await ok('SALES', 'get', `/prices/${of(variant).id}`)) as Array<{ code: string; kind: string; amount: number }>).filter((l) => l.kind === 'DISCOUNT').map((l) => `${l.code.slice(9)} ${l.amount}`);
      const pure = ['CONSUMER 1000', 'INTERVENTION 2000', 'EXCHANGE 3000', 'ADDITIONAL EXCHANGE 500', 'EXCHANGE SCRAP 4000', 'ADDITIONAL EXCHANGE SCRAP 700', 'SSS TATA GROUP 5000'];
      expect((await codes('Pure')).sort()).toEqual([...pure, 'FESTIVAL 55'].sort());
      expect(await codes('Smart')).toEqual(pure);

      const quote = (variant: string, chosen: string[], more = {}) => quoteBody({ priceListId: of(variant).id, chosenCodes: chosen.map((c) => `DISCOUNT:${c}`), ...more });
      expect(await refuse(400, 'SALES', 'post', '/quotations/preview', await quote('Creative', ['EXCHANGE', 'LOYALTY']))).toContain('cannot be given together');
      expect(await refuse(400, 'SALES', 'post', '/quotations/preview', await quote('Pure', ['SSS TATA GROUP'], { sss: 100 }))).toContain('already chosen');
      const lead = await newLead();
      const ends = async (chosen: string[]) => {
        const q = await ok('SALES', 'post', `/leads/${lead.id}/quotations`, await quote('Pure', chosen));
        return new Date(new Date((await ok('SALES', 'get', `/quotations/${q.id}`)).validUntil).getTime() + 5.5 * 3600000).toISOString().slice(0, 10);
      };
      // A quotation ends with the offers in it.
      expect([await ends(['CONSUMER']) <= iso(5), await ends(['EXCHANGE', 'ADDITIONAL EXCHANGE'])]).toEqual([true, iso(1)]);

      // A price file does not bring old schemes back, and a new variant gets the scheme of the letter.
      const again = await ok('GM', 'post', '/import/prices', { rows: [car('Pure 1.2', { CONSUMER: 99 }), car('Pure S 1.2')] });
      expect(again.notes.join(' ')).toContain('scheme letter');
      expect((await codes('Pure')).sort()).toEqual([...pure, 'FESTIVAL 55'].sort());
      const fresh = await prisma.priceListItem.findFirstOrThrow({ where: { modelYear: 2041, model: of('Pure').model, variant: 'Pure S 1.2' } });
      expect(JSON.stringify(fresh.lines)).toContain('INTERVENTION');

      // The day after the carnival its bonuses are gone, the rest stays.
      const now = of('Pure').id;
      const lines = (await prisma.priceListItem.findUniqueOrThrow({ where: { id: now } })).lines as Array<{ until?: string }>;
      await prisma.priceListItem.update({ where: { id: now }, data: { lines: lines.map((l) => (l.until ? { ...l, until: iso(-1) } : l)) } });
      expect((await codes('Pure')).filter((c) => c.startsWith('ADDITIONAL'))).toEqual([]);
      await refuse(400, 'SALES', 'post', '/quotations/preview', await quote('Pure', ['EXCHANGE', 'ADDITIONAL EXCHANGE']));

      // An ended letter goes on, and the seniors get a job until the next one is used.
      await prisma.schemeLetter.update({ where: { id }, data: { endsOn: new Date(iso(-1)) } });
      await app.get(ControlService).sweep();
      expect(await tasksOf('GM', 'PV')).toEqual(['SCHEME_LETTER']);
      const next = (await post('GM', pages())).body.data.id;
      expect((await ok('GM', 'get', `/scheme-letters/${next}`)).cars.find((c: { id: string }) => c.id === of('Smart').id)).toMatchObject({ picked: true, row: rowOf('Pure') });
      await ok('GM', 'post', `/scheme-letters/${next}/apply`, { picks: [], keep: ['DISCOUNT:FESTIVAL'] });
      expect(await tasksOf('GM', 'PV')).toEqual([]);
      expect((await ok('GM', 'get', '/scheme-letters')).find((l: { id: string }) => l.id === id).status).toBe('OLD');
    } finally {
      await prisma.schemeLetter.deleteMany({ where: { fileName: 'letter.pdf' } });
      await prisma.priceListItem.updateMany({ where: { modelYear: 2041 }, data: { active: false } });
    }
  });

  it('makes Excel files with dropdowns from the live lists', async () => {
    const file = await ok('GM', 'get', '/templates/stock');
    const wb = new Workbook();
    await wb.xlsx.load(Buffer.from(file.base64, 'base64') as unknown as Parameters<typeof wb.xlsx.load>[0]);
    const ws = wb.getWorksheet('Stock')!;
    for (const cell of ['A2', 'B2', 'C2', 'D2', 'E2', 'I2']) expect(ws.getCell(cell).dataValidation).toMatchObject({ type: 'list', errorStyle: 'stop' });
    // Excel refuses a longer list formula.
    for (const cell of ['B2', 'C2', 'D2', 'E2']) expect(ws.getCell(cell).dataValidation.formulae[0].length).toBeLessThanOrEqual(255);
    expect(wb.getWorksheet('Lists')!.state).toBe('hidden');
    await refuse(403, 'SALES', 'get', '/templates/prices');
    await refuse(400, 'GM', 'get', '/templates/other');
  });

  it('guards staff changes', async () => {
    await refuse(403, 'SALES', 'patch', `/users/${ids.SALES}`, { discountCap: 100000 });
    await refuse(400, 'GM', 'patch', `/users/${ids.GM}`, { status: 'INACTIVE' });
    await refuse(403, 'GM', 'post', '/users', { salesTeamId: `X${RUN}`, name: 'Fake Owner', password: 'longenough1', role: 'OWNER' });
    await refuse(409, 'GM', 'patch', `/users/${ids.SALES}`, { status: 'INACTIVE' });
    const other = await prisma.task.findFirstOrThrow({ where: { assignedToId: ids.SALES, status: 'OPEN' } });
    await refuse(404, 'CRM', 'post', `/tasks/${other.id}/complete`);
    await refuse(400, 'SALES', 'post', `/tasks/${other.id}/complete`);
  });
});
