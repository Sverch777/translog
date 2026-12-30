const express = require('express');
const { db, CITIES, distance, calcPrice, makeTrack } = require('../db');
const { needLogin, needRole } = require('../middleware/auth');

const router = express.Router();

const STATUSES = ['new', 'accepted', 'in_warehouse', 'in_transit', 'delivered', 'cancelled'];

function addHistory(orderId, status, comment, userId) {
  db.prepare('INSERT INTO order_history (order_id,status,comment,user_id) VALUES (?,?,?,?)')
    .run(orderId, status, comment || '', userId);
}

// список міст
router.get('/cities', (req, res) => {
  res.json(Object.keys(CITIES));
});

// калькулятор вартості (доступний усім)
router.get('/calc', (req, res) => {
  const { from, to } = req.query;
  const weight = parseFloat(req.query.weight);
  const volume = parseFloat(req.query.volume) || 0;
  if (!CITIES[from] || !CITIES[to] || !(weight > 0)) {
    return res.status(400).json({ error: 'Перевірте міста та вагу' });
  }
  res.json({ distance: distance(from, to), price: calcPrice(from, to, weight, volume) });
});

// відстеження за трек-номером (без особистих даних)
router.get('/track/:track', (req, res) => {
  const order = db.prepare(`SELECT id, track, from_city, to_city, status, weight, created_at, delivered_at
                            FROM orders WHERE track = ?`).get(req.params.track.trim().toUpperCase());
  if (!order) return res.status(404).json({ error: 'Відправлення з таким номером не знайдено' });
  order.history = db.prepare('SELECT status, comment, created_at FROM order_history WHERE order_id = ? ORDER BY id')
    .all(order.id);
  delete order.id;
  res.json(order);
});

// створення заявки клієнтом
router.post('/orders', needRole('client', 'manager', 'admin'), (req, res) => {
  const b = req.body;
  const weight = parseFloat(b.weight);
  const volume = parseFloat(b.volume) || 0;
  if (!CITIES[b.from_city] || !CITIES[b.to_city]) {
    return res.status(400).json({ error: 'Оберіть міста зі списку' });
  }
  if (!(weight > 0) || weight > 10000) {
    return res.status(400).json({ error: 'Вага має бути від 0 до 10000 кг' });
  }
  if (!b.receiver_name || !b.receiver_phone) {
    return res.status(400).json({ error: 'Вкажіть отримувача та його телефон' });
  }
  if (!/^\+?[0-9 ()-]{10,17}$/.test(b.receiver_phone)) {
    return res.status(400).json({ error: 'Невірний формат телефону' });
  }
  const dist = distance(b.from_city, b.to_city);
  const price = calcPrice(b.from_city, b.to_city, weight, volume);
  let track = makeTrack();
  while (db.prepare('SELECT id FROM orders WHERE track=?').get(track)) track = makeTrack();

  const info = db.prepare(`INSERT INTO orders (track,client_id,from_city,to_city,receiver_name,receiver_phone,cargo,weight,volume,distance,price)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(track, req.session.user.id, b.from_city, b.to_city, b.receiver_name, b.receiver_phone, b.cargo || '', weight, volume, dist, price);
  addHistory(info.lastInsertRowid, 'new', 'Заявку створено', req.session.user.id);
  res.status(201).json({ id: Number(info.lastInsertRowid), track, price, distance: dist });
});

// список заявок (кожна роль бачить своє)
router.get('/orders', needLogin, (req, res) => {
  const u = req.session.user;
  let sql = `SELECT o.*, c.full_name AS client_name, w.name AS warehouse_name, du.full_name AS driver_name
             FROM orders o
             LEFT JOIN users c ON c.id = o.client_id
             LEFT JOIN warehouses w ON w.id = o.warehouse_id
             LEFT JOIN drivers d ON d.id = o.driver_id
             LEFT JOIN users du ON du.id = d.user_id
             WHERE 1=1`;
  const params = [];
  if (u.role === 'client') {
    sql += ' AND o.client_id = ?';
    params.push(u.id);
  } else if (u.role === 'driver') {
    sql += ' AND d.user_id = ?';
    params.push(u.id);
  }
  if (req.query.status && STATUSES.includes(req.query.status)) {
    sql += ' AND o.status = ?';
    params.push(req.query.status);
  }
  if (req.query.q) {
    sql += ' AND (o.track LIKE ? OR o.receiver_name LIKE ? OR o.to_city LIKE ? OR c.full_name LIKE ?)';
    const q = '%' + req.query.q + '%';
    params.push(q, q, q, q);
  }
  sql += ' ORDER BY o.created_at DESC';
  res.json(db.prepare(sql).all(...params));
});

function getOrderFull(id) {
  return db.prepare(`SELECT o.*, c.full_name AS client_name, c.phone AS client_phone, w.name AS warehouse_name,
          du.full_name AS driver_name, du.phone AS driver_phone, v.plate, v.model, d.user_id AS driver_user_id
     FROM orders o
     LEFT JOIN users c ON c.id = o.client_id
     LEFT JOIN warehouses w ON w.id = o.warehouse_id
     LEFT JOIN drivers d ON d.id = o.driver_id
     LEFT JOIN users du ON du.id = d.user_id
     LEFT JOIN vehicles v ON v.id = d.vehicle_id
     WHERE o.id = ?`).get(id);
}

function canSee(user, order) {
  if (user.role === 'admin' || user.role === 'manager') return true;
  if (user.role === 'client') return order.client_id === user.id;
  if (user.role === 'driver') return order.driver_user_id === user.id;
  return false;
}

router.get('/orders/:id', needLogin, (req, res) => {
  const order = getOrderFull(req.params.id);
  if (!order || !canSee(req.session.user, order)) {
    return res.status(404).json({ error: 'Заявку не знайдено' });
  }
  order.history = db.prepare(`SELECT h.status, h.comment, h.created_at, u.full_name AS user_name
       FROM order_history h LEFT JOIN users u ON u.id = h.user_id
       WHERE h.order_id = ? ORDER BY h.id`).all(order.id);
  res.json(order);
});

// зміна статусу
router.patch('/orders/:id/status', needLogin, (req, res) => {
  const u = req.session.user;
  const { status, comment } = req.body;
  const order = getOrderFull(req.params.id);
  if (!order || !canSee(u, order)) return res.status(404).json({ error: 'Заявку не знайдено' });
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Невідомий статус' });

  // обмеження для різних ролей
  if (u.role === 'client' && !(status === 'cancelled' && order.status === 'new')) {
    return res.status(403).json({ error: 'Скасувати можна лише нову заявку' });
  }
  if (u.role === 'driver' && !['in_transit', 'delivered'].includes(status)) {
    return res.status(403).json({ error: 'Водій може ставити лише статуси "В дорозі" та "Доставлено"' });
  }
  if (order.status === 'delivered' || order.status === 'cancelled') {
    return res.status(400).json({ error: 'Заявка вже закрита' });
  }

  const deliveredAt = status === 'delivered' ? "datetime('now','localtime')" : 'NULL';
  db.prepare(`UPDATE orders SET status = ?, delivered_at = ${deliveredAt} WHERE id = ?`).run(status, order.id);
  addHistory(order.id, status, comment, u.id);

  // якщо доставлено - звільняємо машину, якщо в неї більше нема рейсів
  if (status === 'delivered' && order.driver_id) {
    const left = db.prepare(`SELECT COUNT(*) c FROM orders WHERE driver_id = ? AND status = 'in_transit'`).get(order.driver_id).c;
    if (left === 0) {
      db.prepare(`UPDATE vehicles SET status='free' WHERE id = (SELECT vehicle_id FROM drivers WHERE id=?) AND status='on_route'`)
        .run(order.driver_id);
    }
  }
  if (status === 'in_transit' && order.driver_id) {
    db.prepare(`UPDATE vehicles SET status='on_route' WHERE id = (SELECT vehicle_id FROM drivers WHERE id=?)`).run(order.driver_id);
  }
  res.json({ ok: true });
});

// призначення складу і водія (диспетчер)
router.patch('/orders/:id/assign', needRole('manager', 'admin'), (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Заявку не знайдено' });
  const whId = req.body.warehouse_id ? Number(req.body.warehouse_id) : null;
  const drId = req.body.driver_id ? Number(req.body.driver_id) : null;

  if (drId) {
    // перевіряємо, чи влізе вантаж у машину водія
    const v = db.prepare(`SELECT v.* FROM drivers d JOIN vehicles v ON v.id = d.vehicle_id WHERE d.id = ?`).get(drId);
    if (!v) return res.status(400).json({ error: 'У водія немає закріпленого автомобіля' });
    if (v.status === 'repair') return res.status(400).json({ error: 'Автомобіль водія на ремонті' });
    const load = db.prepare(`SELECT COALESCE(SUM(weight),0) s FROM orders
         WHERE driver_id = ? AND status IN ('in_warehouse','in_transit') AND id <> ?`).get(drId, order.id).s;
    if (load + order.weight > v.capacity_kg) {
      return res.status(400).json({ error: `Перевантаження: ${load + order.weight} кг при вантажопідйомності ${v.capacity_kg} кг` });
    }
  }
  db.prepare('UPDATE orders SET warehouse_id = ?, driver_id = ? WHERE id = ?').run(whId, drId, order.id);
  if (order.status === 'new') {
    db.prepare(`UPDATE orders SET status='accepted' WHERE id=?`).run(order.id);
    addHistory(order.id, 'accepted', 'Заявку прийнято диспетчером', req.session.user.id);
  }
  res.json({ ok: true });
});

module.exports = router;
