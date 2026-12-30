const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../db');

const router = express.Router();

// вхід
router.post('/login', (req, res) => {
  const { login, password } = req.body;
  if (!login || !password) {
    return res.status(400).json({ error: 'Введіть логін і пароль' });
  }
  const user = db.prepare('SELECT * FROM users WHERE login = ?').get(login.trim());
  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ error: 'Невірний логін або пароль' });
  }
  req.session.user = { id: user.id, login: user.login, name: user.full_name, role: user.role };
  res.json(req.session.user);
});

// реєстрація (тільки клієнти)
router.post('/register', (req, res) => {
  const { login, password, full_name, phone } = req.body;
  if (!login || !password || !full_name) {
    return res.status(400).json({ error: 'Заповніть усі обовʼязкові поля' });
  }
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(login)) {
    return res.status(400).json({ error: 'Логін: 3-20 латинських літер, цифр або _' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Пароль має бути не коротший за 6 символів' });
  }
  const exists = db.prepare('SELECT id FROM users WHERE login = ?').get(login);
  if (exists) {
    return res.status(409).json({ error: 'Такий логін вже зайнятий' });
  }
  const info = db.prepare('INSERT INTO users (login,password,full_name,phone,role) VALUES (?,?,?,?,?)')
    .run(login, bcrypt.hashSync(password, 8), full_name, phone || '', 'client');
  req.session.user = { id: Number(info.lastInsertRowid), login, name: full_name, role: 'client' };
  res.status(201).json(req.session.user);
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// хто зараз залогінений
router.get('/me', (req, res) => {
  res.json(req.session.user || null);
});

module.exports = router;
