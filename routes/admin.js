const express = require('express');
const bcrypt = require('bcryptjs');
const { db, CITIES } = require('../db');
const { needRole } = require('../middleware/auth');

const router = express.Router();

/* ---------- Транспорт ---------- */
router.get('/vehicles', needRole('manager', 'admin'), (req, res) => {
  res.json(db.prepare(`SELECT v.*, u.full_name AS driver_name FROM vehicles v
     LEFT JOIN drivers d ON d.vehicle_id = v.id LEFT JOIN users u ON u.id = d.user_id ORDER BY v.id`).all());
});

router.post('/vehicles', needRole('admin'), (req, res) => {
  const { plate, model, capacity_kg } = req.body;
  if (!plate || !model || !(capacity_kg > 0)) return res.status(400).json({ error: 'Заповніть усі поля' });
  try {
    const info = db.prepare('INSERT INTO vehicles (plate,model,capacity_kg) VALUES (?,?,?)').run(plate.toUpperCase(), model, capacity_kg);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  } catch (e) {
    res.status(409).json({ error: 'Автомобіль з таким номером вже є' });
  }
});

router.put('/vehicles/:id', needRole('manager', 'admin'), (req, res) => {
  const v = db.prepare('SELECT * FROM vehicles WHERE id=?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Не знайдено' });
  const status = req.body.status || v.status;
  if (!['free', 'on_route', 'repair'].includes(status)) return res.status(400).json({ error: 'Невірний статус' });
  db.prepare('UPDATE vehicles SET model=?, capacity_kg=?, status=? WHERE id=?')
    .run(req.body.model || v.model, req.body.capacity_kg || v.capacity_kg, status, v.id);
  res.json({ ok: true });
});

router.delete('/vehicles/:id', needRole('admin'), (req, res) => {
  db.prepare('DELETE FROM vehicles WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

/* ---------- Склади ---------- */
router.get('/warehouses', needRole('manager', 'admin'), (req, res) => {
  res.json(db.prepare(`SELECT w.*,
      (SELECT COUNT(*) FROM orders o WHERE o.warehouse_id = w.id AND o.status = 'in_warehouse') AS cargo_now
      FROM warehouses w ORDER BY w.id`).all());
});

router.post('/warehouses', needRole('admin'), (req, res) => {
  const { name, city, address, capacity } = req.body;
  if (!name || !CITIES[city]) return res.status(400).json({ error: 'Вкажіть назву і місто' });
  const info = db.prepare('INSERT INTO warehouses (name,city,address,capacity) VALUES (?,?,?,?)')
    .run(name, city, address || '', capacity || 100);
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.delete('/warehouses/:id', needRole('admin'), (req, res) => {
  db.prepare('DELETE FROM warehouses WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

/* ---------- Водії ---------- */
router.get('/drivers', needRole('manager', 'admin'), (req, res) => {
  res.json(db.prepare(`SELECT d.id, d.license, u.full_name, u.phone, v.plate, v.model, v.capacity_kg, v.status AS vehicle_status, d.vehicle_id,
      (SELECT COUNT(*) FROM orders o WHERE o.driver_id = d.id AND o.status IN ('in_warehouse','in_transit')) AS active_orders
      FROM drivers d JOIN users u ON u.id = d.user_id LEFT JOIN vehicles v ON v.id = d.vehicle_id ORDER BY u.full_name`).all());
});

router.put('/drivers/:id', needRole('admin'), (req, res) => {
  db.prepare('UPDATE drivers SET vehicle_id=?, license=? WHERE id=?')
    .run(req.body.vehicle_id || null, req.body.license || '', req.params.id);
  res.json({ ok: true });
});

/* ---------- Користувачі (тільки адмін) ---------- */
router.get('/users', needRole('admin'), (req, res) => {
  res.json(db.prepare('SELECT id, login, full_name, phone, role, created_at FROM users ORDER BY id').all());
});

router.post('/users', needRole('admin'), (req, res) => {
  const { login, password, full_name, phone, role } = req.body;
  if (!login || !password || !full_name || !['admin', 'manager', 'driver', 'client'].includes(role)) {
    return res.status(400).json({ error: 'Заповніть усі поля' });
  }
  if (db.prepare('SELECT id FROM users WHERE login=?').get(login)) {
    return res.status(409).json({ error: 'Логін зайнятий' });
  }
  const info = db.prepare('INSERT INTO users (login,password,full_name,phone,role) VALUES (?,?,?,?,?)')
    .run(login, bcrypt.hashSync(password, 8), full_name, phone || '', role);
  if (role === 'driver') db.prepare('INSERT INTO drivers (user_id) VALUES (?)').run(info.lastInsertRowid);
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.put('/users/:id', needRole('admin'), (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Не знайдено' });
  const role = req.body.role || u.role;
  db.prepare('UPDATE users SET full_name=?, phone=?, role=? WHERE id=?')
    .run(req.body.full_name || u.full_name, req.body.phone ?? u.phone, role, u.id);
  if (req.body.password) {
    db.prepare('UPDATE users SET password=? WHERE id=?').run(bcrypt.hashSync(req.body.password, 8), u.id);
  }
  if (role === 'driver' && !db.prepare('SELECT id FROM drivers WHERE user_id=?').get(u.id)) {
    db.prepare('INSERT INTO drivers (user_id) VALUES (?)').run(u.id);
  }
  res.json({ ok: true });
});

router.delete('/users/:id', needRole('admin'), (req, res) => {
  if (Number(req.params.id) === req.session.user.id) {
    return res.status(400).json({ error: 'Не можна видалити самого себе' });
  }
  db.prepare('DELETE FROM users WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

/* ---------- Статистика для графіків ---------- */
router.get('/stats', needRole('manager', 'admin'), (req, res) => {
  const byStatus = db.prepare('SELECT status, COUNT(*) AS cnt FROM orders GROUP BY status').all();
  const byMonth = db.prepare(`SELECT substr(created_at,1,7) AS month, COUNT(*) AS cnt, SUM(CASE WHEN status='delivered' THEN price ELSE 0 END) AS income
      FROM orders GROUP BY month ORDER BY month DESC LIMIT 6`).all().reverse();
  const byCity = db.prepare(`SELECT to_city AS city, COUNT(*) AS cnt FROM orders GROUP BY to_city ORDER BY cnt DESC LIMIT 7`).all();
  const totals = db.prepare(`SELECT COUNT(*) AS orders,
      SUM(CASE WHEN status='delivered' THEN price ELSE 0 END) AS income,
      SUM(CASE WHEN status NOT IN ('delivered','cancelled') THEN 1 ELSE 0 END) AS active,
      ROUND(SUM(weight)) AS weight FROM orders`).get();
  const avgDays = db.prepare(`SELECT ROUND(AVG(julianday(delivered_at) - julianday(created_at)),1) AS d
      FROM orders WHERE status='delivered' AND delivered_at IS NOT NULL`).get().d;
  const vehicles = db.prepare('SELECT status, COUNT(*) AS cnt FROM vehicles GROUP BY status').all();
  res.json({ byStatus, byMonth, byCity, totals, avgDays, vehicles });
});

module.exports = router;
