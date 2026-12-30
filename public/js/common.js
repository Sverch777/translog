// спільні функції для всіх сторінок

const STATUS_NAMES = {
  new: 'Нова',
  accepted: 'Прийнята',
  in_warehouse: 'На складі',
  in_transit: 'В дорозі',
  delivered: 'Доставлено',
  cancelled: 'Скасовано'
};
const VEHICLE_STATUS = { free: 'Вільний', on_route: 'В рейсі', repair: 'Ремонт' };
const ROLE_NAMES = { admin: 'Адміністратор', manager: 'Диспетчер', driver: 'Водій', client: 'Клієнт' };

// запит до API
async function api(url, method = 'GET', data = null) {
  const opts = { method, headers: {} };
  if (data) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(data);
  }
  const res = await fetch('/api' + url, opts);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'Помилка ' + res.status);
  return json;
}

function statusLabel(s) {
  return `<span class="st st-${s}">${STATUS_NAMES[s] || s}</span>`;
}

function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function money(n) {
  return (n || 0).toLocaleString('uk-UA') + ' грн';
}

function fmtDate(s) {
  if (!s) return '-';
  const [d, t] = s.split(' ');
  const [y, m, day] = d.split('-');
  return `${day}.${m}.${y}` + (t ? ' ' + t.slice(0, 5) : '');
}

function showMsg(el, text, type = 'err') {
  el.className = 'msg ' + type;
  el.textContent = text;
}

// куди йти після входу
function homeFor(role) {
  return { admin: '/admin.html', manager: '/manager.html', driver: '/driver.html', client: '/client.html' }[role] || '/';
}

let currentUser = null;

// малюємо шапку залежно від того хто зайшов
async function initHeader(requiredRoles) {
  currentUser = await api('/auth/me').catch(() => null);
  if (requiredRoles && (!currentUser || !requiredRoles.includes(currentUser.role))) {
    location.href = '/login.html';
    return null;
  }
  const nav = document.querySelector('nav');
  let links = '<a href="/">Головна</a>';
  if (currentUser) {
    links += `<a href="${homeFor(currentUser.role)}">Кабінет</a>`;
    links += `<span class="user-name">${esc(currentUser.name)} (${ROLE_NAMES[currentUser.role]})</span>`;
    links += '<button class="link" id="logoutBtn">Вийти</button>';
  } else {
    links += '<a href="/login.html">Увійти</a><a href="/register.html">Реєстрація</a>';
  }
  nav.innerHTML = links;
  const lb = document.getElementById('logoutBtn');
  if (lb) lb.onclick = async () => { await api('/auth/logout', 'POST'); location.href = '/'; };

  const burger = document.querySelector('.burger');
  if (burger) burger.onclick = () => nav.classList.toggle('open');
  return currentUser;
}

// перемикання вкладок
function initTabs(onChange) {
  document.querySelectorAll('.tabs button').forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll('.tabs button').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.tab).classList.add('active');
      if (onChange) onChange(btn.dataset.tab);
    };
  });
}

async function fillCities(...selects) {
  const cities = await api('/cities');
  selects.forEach(sel => {
    sel.innerHTML = cities.map(c => `<option>${c}</option>`).join('');
  });
}
