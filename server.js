const express = require('express');
const session = require('express-session');
const path = require('path');
const db = require('./db');

db.init();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET || 'translog-dev-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, maxAge: 1000 * 60 * 60 * 8 }
}));

// статичні файли (сторінки, стилі, скрипти)
app.use(express.static(path.join(__dirname, 'public')));
app.use('/vendor/chart.js', express.static(path.join(__dirname, 'node_modules/chart.js/dist')));

// API
app.use('/api/auth', require('./routes/auth'));
app.use('/api', require('./routes/orders'));
app.use('/api', require('./routes/admin'));

app.use('/api', (req, res) => res.status(404).json({ error: 'Не знайдено' }));

// обробка помилок, щоб сервер не падав
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Помилка сервера' });
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`TransLog запущено: http://localhost:${PORT}`));
}

module.exports = app;
