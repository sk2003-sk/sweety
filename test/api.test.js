import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import bcrypt from 'bcryptjs';
import { createApp } from '../server/app.js';
import { connect, setup } from '../server/db.js';
import { reportRanges } from '../server/domain.js';

const date = '2026-10-15';
const password = 'ExamplePassword123!';
const embedded = process.env.DATABASE_URL ? null : new PGlite();
const db = embedded ? {
  async query(sql, parameters) {
    if (parameters === undefined) return embedded.exec(sql);
    const result = await embedded.query(sql, parameters);
    return { ...result, rowCount: result.affectedRows };
  },
  end: () => embedded.close(),
} : connect();
// A DATABASE_URL supplied to this suite must point to a disposable database.
let server;
let baseUrl;

before(async () => {
  await setup(db);
  server = createApp(db, { currentDate: () => date, secureCookies: false }).listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await db.end();
});

async function request(path, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(baseUrl + path, { method, headers, body: body && JSON.stringify(body) });
  return {
    status: response.status,
    setCookie: response.headers.get('set-cookie'),
    body: response.status === 204 ? null : await response.json(),
  };
}

async function account(label) {
  const email = `${label}-${crypto.randomUUID()}@sweety.example`;
  const body = { name: label, email, password };
  const registered = await request('/auth/register', { method: 'POST', body });
  assert.equal(registered.status, 201);
  const login = await request('/auth/login', { method: 'POST', body });
  assert.equal(login.status, 200);
  return { ...body, id: registered.body.id, cookie: login.setCookie.split(';')[0], setCookie: login.setCookie };
}

function add(cookie, body) {
  return request('/readings', { method: 'POST', cookie, body: { date, slot: 1, value: 100, ...body } });
}

test('requires login, hashes passwords and revokes logged-out sessions', async () => {
  assert.equal((await request('/readings')).status, 401);
  const user = await account('Auth');
  assert.match(user.setCookie, /HttpOnly/);
  assert.match(user.setCookie, /SameSite=Strict/);
  const { rows: [stored] } = await db.query('SELECT password_hash FROM users WHERE id = $1', [user.id]);
  assert.notEqual(stored.password_hash, password);
  assert.equal(await bcrypt.compare(password, stored.password_hash), true);
  assert.equal((await request('/auth/register', { method: 'POST', body: user })).status, 409);
  assert.equal((await request('/auth/login', { method: 'POST', body: { ...user, password: 'WrongPassword' } })).status, 401);
  assert.equal((await request('/auth/logout', { method: 'POST', cookie: user.cookie })).status, 204);
  assert.equal((await request('/auth/me', { cookie: user.cookie })).status, 401);
});

test('rejects missing values, decimals, out-of-range values, invalid slots and bad dates', async () => {
  const { cookie } = await account('Validation');
  const cases = [
    [{ value: null }, /enter a glucose value/],
    [{ value: 100.5 }, /whole number/],
    [{ value: 39 }, /between 40 and 600/],
    [{ value: 601 }, /between 40 and 600/],
    [{ slot: 5 }, /four time slots/],
    [{ date: '2026-02-30' }, /valid date/],
    [{ date: '2026-10-16' }, /future/],
  ];
  for (const [fields, message] of cases) {
    const response = await add(cookie, fields);
    assert.equal(response.status, 400);
    assert.match(response.body.message, message);
  }
  assert.equal((await add(cookie, { slot: 2, value: 40 })).status, 201);
  assert.equal((await add(cookie, { slot: 3, value: 600 })).status, 201);
});

test('enforces unique daily slots under concurrent writes and caps the day at four readings', async () => {
  const { cookie } = await account('Slots');
  const results = await Promise.all([add(cookie, {}), add(cookie, {})]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
  assert.match(results.find(({ status }) => status === 409).body.message, /already have a Morning/);
  for (const slot of [2, 3, 4]) assert.equal((await add(cookie, { slot })).status, 201);
  assert.match((await add(cookie, { slot: 4 })).body.message, /only 4 readings per day/);
});

test('lets owners update and delete a reading and isolates it from other users', async () => {
  const first = await account('Owner');
  const second = await account('Other');
  const { body: reading } = await add(first.cookie, {});
  const path = '/readings/' + reading.id;
  const updated = { date, slot: 2, value: 115 };
  assert.deepEqual((await request('/readings', { cookie: second.cookie })).body, []);
  assert.equal((await request(path, { method: 'PUT', body: updated, cookie: second.cookie })).status, 404);
  assert.equal((await request(path, { method: 'DELETE', cookie: second.cookie })).status, 404);
  assert.equal((await request(path, { method: 'PUT', body: updated, cookie: first.cookie })).body.value, 115);
  assert.equal((await request(path, { method: 'DELETE', cookie: first.cookie })).status, 204);
  assert.deepEqual((await request('/readings', { cookie: first.cookie })).body, []);
});

test('reports exact inclusive date ranges, ordered daily slots, rounded averages and empty results', async () => {
  const { cookie } = await account('Reports');
  for (const [readingDate, slot, value] of [
    ['2026-08-31', 1, 500], ['2026-09-01', 2, 90], ['2026-09-30', 2, 101],
    ['2026-10-01', 2, 125], [date, 3, 104], [date, 1, 100],
  ]) assert.equal((await add(cookie, { date: readingDate, slot, value })).status, 201);
  const { status, body } = await request('/reports?date=' + date, { cookie });
  assert.equal(status, 200);
  assert.deepEqual(body.daily.readings.map(({ slot }) => slot), [1, 3]);
  assert.deepEqual([body.daily.highest, body.daily.lowest, body.daily.average, body.daily.count], [104, 100, 102, 2]);
  assert.deepEqual(body.monthToDate, { start: '2026-10-01', end: date, count: 3, lowest: 100, highest: 125, average: 109.7 });
  assert.deepEqual(body.monthly, { start: '2026-09-01', end: '2026-09-30', count: 2, lowest: 90, highest: 101, average: 95.5 });
  const empty = await request('/reports?date=2026-07-05', { cookie });
  assert.deepEqual(empty.body.daily, { start: '2026-07-05', end: '2026-07-05', count: 0, lowest: null, highest: null, average: null, readings: [] });
});

test('handles leap years and the previous month across a year boundary', () => {
  assert.deepEqual(reportRanges('2024-03-01').monthly, ['2024-02-01', '2024-02-29']);
  assert.deepEqual(reportRanges('2026-01-15').monthly, ['2025-12-01', '2025-12-31']);
});
