// End-to-end API tests. They need a throwaway MongoDB:
//   TEST_MONGO_URI=mongodb://127.0.0.1:27017/tatacar_test npm test
// The database named in TEST_MONGO_URI is DROPPED at the start of the run.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';
import User from '../models/User.js';

const uri = process.env.TEST_MONGO_URI;
if (!uri) throw new Error('Set TEST_MONGO_URI to a throwaway database (it will be dropped).');
if (!/test/i.test(new URL(uri).pathname)) throw new Error('TEST_MONGO_URI database name must contain "test".');

const PORT = process.env.TEST_PORT || '8080';
const base = `http://127.0.0.1:${PORT}`;
let server;
const tokens = {};

const call = async (method, path, { as, body } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(as ? { authorization: `Bearer ${tokens[as]}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
};

before(async () => {
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await User.init();
  await User.create([
    { userId: 'admin1', username: 'Admin', password: 'pw-admin1', role: 'admin' },
    { userId: 'lead1', username: 'Team Lead', password: 'pw-lead1', role: 'teamLead' },
    { userId: 'sales1', username: 'Sales One', password: 'pw-sales1', role: 'sales' },
    { userId: 'sales2', username: 'Sales Two', password: 'pw-sales2', role: 'sales' },
  ]);

  server = spawn(process.execPath, ['index.js'], { env: { ...process.env, MONGO_URI: uri, PORT }, stdio: 'ignore' });
  for (let i = 0; ; i++) {
    try { await fetch(`${base}/stats`); break; } catch (e) {
      if (i > 100) throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  for (const id of ['admin1', 'lead1', 'sales1', 'sales2']) {
    const r = await call('POST', '/auth/login', { body: { userId: id, password: `pw-${id}` } });
    assert.equal(r.status, 200, `login ${id}`);
    tokens[id] = r.json.data.auth.accessToken;
  }
});

after(async () => {
  server?.kill();
  await mongoose.disconnect();
});

test('signup is refused without an admin login', async () => {
  const body = { userId: 'evil', username: 'evil', password: 'x', role: 'admin' };
  assert.equal((await call('POST', '/auth/signup', { body })).status, 401);
  assert.equal((await call('POST', '/auth/signup', { as: 'sales1', body })).status, 403);
  assert.equal(await User.countDocuments({ userId: 'evil' }), 0);
});

test('an admin can create a user, without receiving that user\'s tokens', async () => {
  const r = await call('POST', '/auth/signup', { as: 'admin1', body: { userId: 'new1', username: 'New One', password: 'pw-new1' } });
  assert.equal(r.status, 201);
  assert.equal(r.json.data.user.role, 'sales');
  assert.equal(r.json.data.auth, undefined);
  assert.equal((await call('POST', '/auth/login', { body: { userId: 'new1', password: 'pw-new1' } })).status, 200);
});

test('refresh token must be a string, so a query operator cannot match someone else\'s session', async () => {
  const r = await call('POST', '/auth/refresh-token', { body: { refreshToken: { $ne: null } } });
  assert.equal(r.status, 400);
  assert.equal(r.json.data, undefined);
});

test('bookings and quotations get their own IDs', async () => {
  for (const [path, key] of [['/bookings', 'bookingId'], ['/quotations', 'quotationId']]) {
    const a = await call('POST', path, { as: 'sales1', body: { customerName: 'A' } });
    const b = await call('POST', path, { as: 'sales1', body: { customerName: 'B' } });
    assert.equal(a.status, 201, path);
    assert.equal(b.status, 201, path);
    assert.ok(a.json.data[key]);
    assert.notEqual(a.json.data[key], b.json.data[key]);
  }
});

test('sales staff only reach their own bookings and quotations', async () => {
  for (const path of ['/bookings', '/quotations']) {
    const id = (await call('POST', path, { as: 'sales1', body: { customerName: 'Mine' } })).json.data._id;
    assert.equal((await call('GET', `${path}/${id}`, { as: 'sales1' })).status, 200);
    assert.equal((await call('GET', `${path}/${id}`, { as: 'sales2' })).status, 404);
    assert.equal((await call('GET', `${path}/${id}`, { as: 'lead1' })).status, 200);
    const other = await call('GET', path, { as: 'sales2' });
    assert.equal(other.json.data.length, 0);
    assert.equal(other.json.pagination.total, 0);
    assert.ok((await call('GET', path, { as: 'lead1' })).json.data.length > 0);
    if (path === '/bookings') {
      const patch = (as) => call('PATCH', `${path}/${id}/status`, { as, body: { status: 'confirmed' } });
      assert.equal((await patch('sales2')).status, 404);
      assert.equal((await patch('sales1')).status, 200);
    }
  }
});

test('sales staff only reach leads assigned to them', async () => {
  const id = (await call('POST', '/leads', { as: 'sales1', body: { customerName: 'L', customerMobile: '9999999999' } })).json.data._id;
  const attempts = [
    ['GET', `/leads/${id}`],
    ['PATCH', `/leads/${id}/status`, { status: 'contacted' }],
    ['POST', `/leads/${id}/activities`, { type: 'call', note: 'hi' }],
    ['PATCH', `/leads/${id}/follow-up`, { followUpDate: '2030-01-01' }],
  ];
  for (const [method, path, body] of attempts) {
    assert.equal((await call(method, path, { as: 'sales2', body })).status, 404, `${method} ${path}`);
    assert.equal((await call(method, path, { as: 'sales1', body })).status, 200, `${method} ${path}`);
    assert.equal((await call(method, path, { as: 'lead1', body })).status, 200, `${method} ${path}`);
  }
});

test('a scheduled test drive shows up for the person who scheduled it, and only them', async () => {
  const r = await call('POST', '/test-drives', { as: 'sales1', body: { customerName: 'T', scheduledAt: '2030-01-01' } });
  const id = r.json.data._id;
  assert.equal((await call('GET', '/test-drives', { as: 'sales1' })).json.data.length, 1);
  assert.equal((await call('GET', '/test-drives', { as: 'sales2' })).json.data.length, 0);
  assert.equal((await call('PATCH', `/test-drives/${id}/start`, { as: 'sales2' })).status, 404);
  assert.equal((await call('PATCH', `/test-drives/${id}/start`, { as: 'sales1' })).status, 200);
  assert.equal((await call('PATCH', `/test-drives/${id}/complete`, { as: 'sales2', body: {} })).status, 404);
  assert.equal((await call('PATCH', `/test-drives/${id}/complete`, { as: 'sales1', body: {} })).status, 200);
});

test('an unknown status is rejected instead of being saved', async () => {
  const booking = (await call('POST', '/bookings', { as: 'sales1', body: { customerName: 'S' } })).json.data;
  const vehicle = (await call('POST', '/vehicles', { as: 'admin1', body: { model: 'Nexon', variant: 'X', vin: 'TESTVIN1' } })).json.data;
  for (const path of [`/bookings/${booking._id}`, `/vehicles/${vehicle._id}`]) {
    assert.notEqual((await call('PATCH', `${path}/status`, { as: 'admin1', body: { status: 'nonsense' } })).status, 200, path);
  }
  assert.equal((await call('GET', `/bookings/${booking._id}`, { as: 'admin1' })).json.data.status, 'pending');
});

test('every protected route still needs a login, and admin routes an admin', async () => {
  for (const p of ['/stock', '/schemes', '/quotations', '/bookings', '/leads', '/vehicles', '/test-drives', '/admin/user-info']) {
    assert.equal((await call('GET', p)).status, 401, p);
  }
  assert.equal((await call('GET', '/admin/user-info', { as: 'lead1' })).status, 403);
  assert.equal((await call('GET', '/admin/user-info', { as: 'admin1' })).status, 200);
});

test('one request uses exactly one unit of the rate limit', async () => {
  for (const path of ['/stock', '/vehicles', '/test-drives', '/admin/user-info']) {
    const remaining = async () => {
      const res = await fetch(base + path, { headers: { authorization: `Bearer ${tokens.admin1}` } });
      return Number(res.headers.get('ratelimit-remaining'));
    };
    const first = await remaining();
    assert.equal(first - (await remaining()), 1, path);
  }
});
