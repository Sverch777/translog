// Робота з базою даних SQLite (вбудований модуль node:sqlite)
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const bcrypt = require('bcryptjs');

const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'translog.db');
const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA foreign_keys = ON');

// міста, з якими працює підприємство (координати потрібні для відстані)
const CITIES = {
  'Вінниця': [49.2331, 28.4682],
  'Київ': [50.4501, 30.5234],
  'Львів': [49.8397, 24.0297],
  'Одеса': [46.4825, 30.7233],
  'Харків': [49.9935, 36.2304],
  'Дніпро': [48.4647, 35.0462],
  'Житомир': [50.2547, 28.6587],
  'Хмельницький': [49.4229, 26.9871],
  'Тернопіль': [49.5535, 25.5948],
  'Чернівці': [48.2915, 25.9403],
  'Полтава': [49.5883, 34.5514],
  'Черкаси': [49.4444, 32.0598]
};

// відстань між містами по дорогах (приблизно: пряма * 1.25)
function distance(cityA, cityB) {
  if (cityA === cityB) return 15;
  const a = CITIES[cityA], b = CITIES[cityB];
  if (!a || !b) return null;
  const R = 6371;
  const toRad = x => x * Math.PI / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)) * 1.25);
}

// вартість доставки: P = Pб + kм*m + kв*V + kд*L
const TARIFF = { base: 60, perKg: 4, perM3: 150, perKm: 0.8 };
function calcPrice(from, to, weight, volume) {
  const L = distance(from, to);
  if (L === null) return null;
  let p = TARIFF.base + TARIFF.perKg * weight + TARIFF.perM3 * (volume || 0) + TARIFF.perKm * L;
  return Math.round(p);
}

function init() {
  db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    login TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    full_name TEXT NOT NULL,
    phone TEXT,
    role TEXT NOT NULL CHECK (role IN ('admin','manager','driver','client')),
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );
  CREATE TABLE IF NOT EXISTS warehouses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    address TEXT,
    capacity INTEGER DEFAULT 100
  );
  CREATE TABLE IF NOT EXISTS vehicles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plate TEXT UNIQUE NOT NULL,
    model TEXT NOT NULL,
    capacity_kg INTEGER NOT NULL,
    status TEXT DEFAULT 'free' CHECK (status IN ('free','on_route','repair'))
  );
  CREATE TABLE IF NOT EXISTS drivers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    license TEXT,
    vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL
  );
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    track TEXT UNIQUE NOT NULL,
    client_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    from_city TEXT NOT NULL,
    to_city TEXT NOT NULL,
    receiver_name TEXT NOT NULL,
    receiver_phone TEXT NOT NULL,
    cargo TEXT,
    weight REAL NOT NULL,
    volume REAL DEFAULT 0,
    distance INTEGER,
    price INTEGER,
    status TEXT DEFAULT 'new',
    warehouse_id INTEGER REFERENCES warehouses(id) ON DELETE SET NULL,
    driver_id INTEGER REFERENCES drivers(id) ON DELETE SET NULL,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    delivered_at TEXT
  );
  CREATE TABLE IF NOT EXISTS order_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    comment TEXT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );
  `);

  const cnt = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (cnt === 0) seed();
}

function makeTrack() {
  return 'TL' + Math.floor(100000000 + Math.random() * 899999999);
}

// тестові дані, щоб було що показати
function seed() {
  const addUser = db.prepare('INSERT INTO users (login,password,full_name,phone,role) VALUES (?,?,?,?,?)');
  const h = p => bcrypt.hashSync(p, 8);
  addUser.run('admin', h('admin123'), 'Адміністратор системи', '+380671112233', 'admin');
  addUser.run('manager', h('manager123'), 'Ковальчук Ірина Петрівна', '+380672223344', 'manager');
  const d1 = addUser.run('driver1', h('driver123'), 'Мельник Сергій Іванович', '+380503334455', 'driver').lastInsertRowid;
  const d2 = addUser.run('driver2', h('driver123'), 'Бондар Олег Миколайович', '+380504445566', 'driver').lastInsertRowid;
  const d3 = addUser.run('driver3', h('driver123'), 'Ткачук Андрій Васильович', '+380935556677', 'driver').lastInsertRowid;
  const c1 = addUser.run('client', h('client123'), 'ТОВ "Агросвіт"', '+380631234567', 'client').lastInsertRowid;
  const c2 = addUser.run('shop_vn', h('client123'), 'ФОП Савчук М.О.', '+380987654321', 'client').lastInsertRowid;
  const c3 = addUser.run('mebli', h('client123'), 'Меблева фабрика "Подільська"', '+380681119900', 'client').lastInsertRowid;

  const addWh = db.prepare('INSERT INTO warehouses (name,city,address,capacity) VALUES (?,?,?,?)');
  addWh.run('Центральний склад', 'Вінниця', 'вул. Немирівське шосе, 76', 500);
  addWh.run('Склад Київ-Лівий берег', 'Київ', 'вул. Бориспільська, 9', 400);
  addWh.run('Склад Львів', 'Львів', 'вул. Городоцька, 220', 300);
  addWh.run('Склад Одеса', 'Одеса', 'вул. Академіка Заболотного, 3', 250);

  const addV = db.prepare('INSERT INTO vehicles (plate,model,capacity_kg,status) VALUES (?,?,?,?)');
  const v1 = addV.run('АВ 1234 ВК', 'Mercedes-Benz Sprinter', 1500, 'on_route').lastInsertRowid;
  const v2 = addV.run('АВ 5678 ВІ', 'Renault Master', 1600, 'free').lastInsertRowid;
  const v3 = addV.run('АВ 4321 СН', 'MAN TGL 12.250', 6000, 'on_route').lastInsertRowid;
  addV.run('АВ 8765 АР', 'Iveco Daily', 3000, 'repair');
  addV.run('АВ 2468 КМ', 'Volkswagen Crafter', 1400, 'free');

  const addDr = db.prepare('INSERT INTO drivers (user_id,license,vehicle_id) VALUES (?,?,?)');
  const dr1 = addDr.run(d1, 'ВХК 123456', v1).lastInsertRowid;
  const dr2 = addDr.run(d2, 'ВХМ 654321', v3).lastInsertRowid;
  const dr3 = addDr.run(d3, 'ВХО 112233', v2).lastInsertRowid;

  const addOrder = db.prepare(`INSERT INTO orders
    (track,client_id,from_city,to_city,receiver_name,receiver_phone,cargo,weight,volume,distance,price,status,warehouse_id,driver_id,created_at,delivered_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const addHist = db.prepare('INSERT INTO order_history (order_id,status,comment,user_id,created_at) VALUES (?,?,?,?,?)');

  const cities = Object.keys(CITIES);
  const cargos = ['Насіння кукурудзи', 'Побутова техніка', 'Меблі (шафа, комод)', 'Будматеріали', 'Запчастини',
    'Одяг', 'Канцтовари', 'Продукти (сухі)', 'Документи', 'Електроніка'];
  const names = ['Гнатюк Петро', 'Лисенко Олена', 'Кравець Дмитро', 'Шевчук Марія', 'Поліщук Іван', 'Мороз Наталія'];
  const clients = [c1, c2, c3];
  const drv = [dr1, dr2, dr3];

  // псевдовипадкові дані за останні 6 місяців
  let seedNum = 7;
  const rnd = () => { seedNum = (seedNum * 9301 + 49297) % 233280; return seedNum / 233280; };
  const now = new Date();
  for (let i = 0; i < 46; i++) {
    const from = rnd() < 0.5 ? 'Вінниця' : cities[Math.floor(rnd() * cities.length)];
    let to = cities[Math.floor(rnd() * cities.length)];
    if (to === from) to = 'Київ';
    const weight = Math.round((5 + rnd() * 400) * 10) / 10;
    const volume = Math.round(rnd() * 30) / 10;
    const dist = distance(from, to);
    const price = calcPrice(from, to, weight, volume);
    // перші 8 заявок свіжі (ще в роботі), решта за пів року
    const daysAgo = i < 8 ? Math.floor(i / 2) : Math.floor(rnd() * 175) + 3;
    const created = new Date(now.getTime() - daysAgo * 86400000);
    const createdStr = created.toISOString().slice(0, 10) + ' ' + String(8 + Math.floor(rnd() * 10)).padStart(2, '0') + ':' + String(Math.floor(rnd() * 60)).padStart(2, '0') + ':00';
    let status;
    if (daysAgo > 10) status = rnd() < 0.92 ? 'delivered' : 'cancelled';
    else status = ['new', 'new', 'accepted', 'in_warehouse', 'in_transit', 'in_transit', 'delivered', 'in_warehouse'][i % 8];
    const whRow = db.prepare('SELECT id FROM warehouses WHERE city=?').get(from);
    const wh = whRow ? whRow.id : 1;
    const driver = (status === 'new' || status === 'accepted' || status === 'cancelled') ? null : drv[Math.floor(rnd() * 3)];
    const delivered = status === 'delivered'
      ? new Date(created.getTime() + (1 + Math.floor(rnd() * 3)) * 86400000).toISOString().slice(0, 10) + ' 15:30:00'
      : null;
    const id = addOrder.run(makeTrack(), clients[i % 3], from, to, names[i % names.length], '+38067' + (1000000 + i * 7919 % 8999999),
      cargos[i % cargos.length], weight, volume, dist, price, status, status === 'new' ? null : wh, driver, createdStr, delivered).lastInsertRowid;

    addHist.run(id, 'new', 'Заявку створено', clients[i % 3], createdStr);
    const chain = ['accepted', 'in_warehouse', 'in_transit', 'delivered'];
    const comments = { accepted: 'Заявку прийнято диспетчером', in_warehouse: 'Вантаж прийнято на склад', in_transit: 'Вантаж у дорозі', delivered: 'Вантаж доставлено отримувачу' };
    if (status === 'cancelled') {
      addHist.run(id, 'cancelled', 'Скасовано на прохання клієнта', 2, createdStr);
    } else {
      // кожен наступний етап трохи пізніше за попередній
      const shift = { accepted: 1.5, in_warehouse: 5, in_transit: 20 };
      const base = new Date(createdStr.replace(' ', 'T'));
      const stamp = hrs => {
        const t = new Date(base.getTime() + hrs * 3600000);
        const p = n => String(n).padStart(2, '0');
        return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}:00`;
      };
      for (const s of chain) {
        if (chain.indexOf(s) > chain.indexOf(status)) break;
        const drvUser = driver ? db.prepare('SELECT user_id FROM drivers WHERE id=?').get(driver).user_id : null;
        const who = s === 'delivered' || s === 'in_transit' ? drvUser : 2;
        addHist.run(id, s, comments[s], who, s === 'delivered' ? delivered : stamp(shift[s]));
      }
    }
  }
  console.log('База даних заповнена тестовими даними');
}

module.exports = { db, init, CITIES, distance, calcPrice, makeTrack, TARIFF };
