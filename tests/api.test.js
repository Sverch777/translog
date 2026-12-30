// автотести API (запуск: npm test)
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const os = require('os');

// окрема тестова база, щоб не зіпсувати робочу
const tmpDb = path.join(os.tmpdir(), 'translog-test-' + Date.now() + '.db');
process.env.DB_FILE = tmpDb;
const app = require('../server');

let server, base;
const cookies = {};

async function req(who, url, method = 'GET', body) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookies[who]) headers.Cookie = cookies[who];
  const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get('set-cookie');
  if (sc) cookies[who] = sc.split(';')[0];
  return { status: res.status, body: await res.json().catch(() => null) };
}

test.before(async () => {
  server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  base = 'http://localhost:' + server.address().port + '/api';
});

test.after(() => {
  server.close();
  try { fs.unlinkSync(tmpDb); } catch (e) {}
});

test('калькулятор рахує вартість', async () => {
  const r = await req('guest', '/calc?from=Вінниця&to=Київ&weight=10&volume=0');
  assert.strictEqual(r.status, 200);
  assert.ok(r.body.distance > 200 && r.body.distance < 300);
  assert.strictEqual(r.body.price, Math.round(60 + 4 * 10 + 0.8 * r.body.distance));
});

test('калькулятор не приймає відʼємну вагу', async () => {
  const r = await req('guest', '/calc?from=Вінниця&to=Київ&weight=-5');
  assert.strictEqual(r.status, 400);
});

test('вхід з невірним паролем', async () => {
  const r = await req('guest', '/auth/login', 'POST', { login: 'client', password: '111111' });
  assert.strictEqual(r.status, 401);
});

test('гість не бачить список заявок', async () => {
  const r = await req('guest', '/orders');
  assert.strictEqual(r.status, 401);
});

test('клієнт створює заявку і бачить її по трек-номеру', async () => {
  const login = await req('client', '/auth/login', 'POST', { login: 'client', password: 'client123' });
  assert.strictEqual(login.status, 200);
  const r = await req('client', '/orders', 'POST', {
    from_city: 'Вінниця', to_city: 'Львів', receiver_name: 'Тест Тестович',
    receiver_phone: '+380671234567', cargo: 'Коробка', weight: 12, volume: 0.2
  });
  assert.strictEqual(r.status, 201);
  assert.match(r.body.track, /^TL\d{9}$/);
  const t = await req('guest', '/track/' + r.body.track);
  assert.strictEqual(t.status, 200);
  assert.strictEqual(t.body.status, 'new');
});

test('клієнт не має доступу до адмінки', async () => {
  const r = await req('client', '/users');
  assert.strictEqual(r.status, 403);
});

test('диспетчер не може перевантажити машину', async () => {
  await req('manager', '/auth/login', 'POST', { login: 'manager', password: 'manager123' });
  await req('client', '/auth/login', 'POST', { login: 'client', password: 'client123' });
  const big = await req('client', '/orders', 'POST', {
    from_city: 'Вінниця', to_city: 'Одеса', receiver_name: 'Іван', receiver_phone: '+380501112233', weight: 5000
  });
  const drivers = (await req('manager', '/drivers')).body;
  const small = drivers.find(d => d.capacity_kg && d.capacity_kg < 5000 && d.vehicle_status !== 'repair');
  const r = await req('manager', `/orders/${big.body.id}/assign`, 'PATCH', { warehouse_id: 1, driver_id: small.id });
  assert.strictEqual(r.status, 400);
  assert.match(r.body.error, /Перевантаження/);
});
