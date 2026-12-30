// перевірка чи користувач увійшов у систему
function needLogin(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: 'Потрібна авторизація' });
  }
  next();
}

// перевірка ролі, наприклад needRole('admin', 'manager')
function needRole(...roles) {
  return (req, res, next) => {
    if (!req.session.user) {
      return res.status(401).json({ error: 'Потрібна авторизація' });
    }
    if (!roles.includes(req.session.user.role)) {
      return res.status(403).json({ error: 'Недостатньо прав' });
    }
    next();
  };
}

module.exports = { needLogin, needRole };
