// логіка панелі диспетчера та адміністратора
const isAdmin = () => currentUser && currentUser.role === 'admin';
const $ = id => document.getElementById(id);

/* ===== Заявки ===== */
async function loadOrders() {
  const q = new URLSearchParams({ q: $('q').value, status: $('fStatus').value });
  const list = await api('/orders?' + q);
  $('orderRows').innerHTML = list.map(o => `<tr>
    <td><a href="/order.html?id=${o.id}"><b>${o.track}</b></a></td>
    <td>${fmtDate(o.created_at)}</td>
    <td>${esc(o.client_name)}</td>
    <td>${esc(o.from_city)} → ${esc(o.to_city)}</td>
    <td class="num">${o.weight} кг</td>
    <td class="num">${money(o.price)}</td>
    <td>${esc(o.warehouse_name) || '-'}</td>
    <td>${esc(o.driver_name) || '-'}</td>
    <td>${statusLabel(o.status)}</td>
    <td>${['delivered', 'cancelled'].includes(o.status) ? '' :
      `<button class="btn btn-sm" onclick="openAssign(${o.id})">Обробити</button>`}</td>
  </tr>`).join('') || '<tr><td colspan="10">Нічого не знайдено</td></tr>';
  $('ordersCount').textContent = `Знайдено: ${list.length}`;
}

let editId = null;
let editStatus = null; // статус на момент відкриття вікна
async function openAssign(id) {
  editId = id;
  const [o, whs, drs] = await Promise.all([api('/orders/' + id), api('/warehouses'), api('/drivers')]);
  $('mTitle').textContent = `Заявка ${o.track}: ${o.from_city} → ${o.to_city}, ${o.weight} кг`;
  $('mWarehouse').innerHTML = '<option value="">- не обрано -</option>' +
    whs.map(w => `<option value="${w.id}">${esc(w.name)} (${esc(w.city)})</option>`).join('');
  $('mDriver').innerHTML = '<option value="">- не обрано -</option>' +
    drs.map(d => `<option value="${d.id}">${esc(d.full_name)} - ${esc(d.plate || 'без авто')}, ${d.capacity_kg || 0} кг, активних: ${d.active_orders}</option>`).join('');
  $('mWarehouse').value = o.warehouse_id || '';
  $('mDriver').value = o.driver_id || '';
  $('mStatus').value = o.status;
  editStatus = o.status;
  $('mComment').value = '';
  $('mMsg').className = 'msg';
  $('assignModal').classList.add('open');
}

function closeModal() {
  document.querySelectorAll('.modal').forEach(m => m.classList.remove('open'));
}

async function saveAssign() {
  try {
    await api(`/orders/${editId}/assign`, 'PATCH', { warehouse_id: $('mWarehouse').value, driver_id: $('mDriver').value });
    // статус відправляємо тільки якщо диспетчер сам його змінив
    if ($('mStatus').value !== editStatus) {
      await api(`/orders/${editId}/status`, 'PATCH', { status: $('mStatus').value, comment: $('mComment').value });
    }
    closeModal();
    loadOrders();
  } catch (err) {
    showMsg($('mMsg'), err.message);
  }
}

/* ===== Водії ===== */
async function loadDrivers() {
  const list = await api('/drivers');
  $('driverRows').innerHTML = list.map(d => `<tr>
    <td>${esc(d.full_name)}</td><td>${esc(d.phone)}</td><td>${esc(d.license)}</td>
    <td>${d.plate ? esc(d.plate) + ' ' + esc(d.model) : '-'}</td>
    <td>${d.vehicle_status ? `<span class="st st-${d.vehicle_status}">${VEHICLE_STATUS[d.vehicle_status]}</span>` : '-'}</td>
    <td class="num">${d.active_orders}</td>
  </tr>`).join('');
}

/* ===== Транспорт ===== */
async function loadVehicles() {
  const list = await api('/vehicles');
  $('vehicleRows').innerHTML = list.map(v => `<tr>
    <td><b>${esc(v.plate)}</b></td><td>${esc(v.model)}</td><td class="num">${v.capacity_kg} кг</td>
    <td>${esc(v.driver_name) || '-'}</td>
    <td><select onchange="setVehicleStatus(${v.id}, this.value)">
      ${Object.entries(VEHICLE_STATUS).map(([k, n]) => `<option value="${k}" ${k === v.status ? 'selected' : ''}>${n}</option>`).join('')}
    </select></td>
    ${isAdmin() ? `<td><button class="btn btn-danger btn-sm" onclick="delItem('vehicles', ${v.id}, loadVehicles)">Видалити</button></td>` : ''}
  </tr>`).join('');
}

async function setVehicleStatus(id, status) {
  await api('/vehicles/' + id, 'PUT', { status });
  loadVehicles();
}

/* ===== Склади ===== */
async function loadWarehouses() {
  const list = await api('/warehouses');
  $('whRows').innerHTML = list.map(w => `<tr>
    <td>${esc(w.name)}</td><td>${esc(w.city)}</td><td>${esc(w.address)}</td>
    <td class="num">${w.cargo_now} / ${w.capacity}</td>
    ${isAdmin() ? `<td><button class="btn btn-danger btn-sm" onclick="delItem('warehouses', ${w.id}, loadWarehouses)">Видалити</button></td>` : ''}
  </tr>`).join('');
}

async function delItem(type, id, reload) {
  if (!confirm('Видалити запис?')) return;
  try {
    await api(`/${type}/${id}`, 'DELETE');
    reload();
  } catch (err) { alert(err.message); }
}

/* ===== Статистика ===== */
let charts = [];
async function loadStats() {
  const s = await api('/stats');
  $('sOrders').textContent = s.totals.orders;
  $('sActive').textContent = s.totals.active;
  $('sIncome').textContent = money(s.totals.income);
  $('sDays').textContent = (s.avgDays || 0) + ' дн.';

  charts.forEach(c => c.destroy());
  charts = [];
  const months = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];
  const mLabel = m => months[Number(m.slice(5, 7)) - 1] + ' ' + m.slice(2, 4);
  const colors = { new: '#6366f1', accepted: '#f59e0b', in_warehouse: '#8b5cf6', in_transit: '#3b82f6', delivered: '#10b981', cancelled: '#9ca3af' };

  charts.push(new Chart($('chMonth'), {
    type: 'bar',
    data: {
      labels: s.byMonth.map(r => mLabel(r.month)),
      datasets: [{ label: 'Заявок', data: s.byMonth.map(r => r.cnt), backgroundColor: '#1f4e79' }]
    },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false } } }
  }));
  charts.push(new Chart($('chStatus'), {
    type: 'doughnut',
    data: {
      labels: s.byStatus.map(r => STATUS_NAMES[r.status]),
      datasets: [{ data: s.byStatus.map(r => r.cnt), backgroundColor: s.byStatus.map(r => colors[r.status]) }]
    },
    options: { maintainAspectRatio: false, plugins: { legend: { position: 'right' } } }
  }));
  charts.push(new Chart($('chIncome'), {
    type: 'line',
    data: {
      labels: s.byMonth.map(r => mLabel(r.month)),
      datasets: [{ label: 'Дохід, грн', data: s.byMonth.map(r => r.income), borderColor: '#f28c28', backgroundColor: 'rgba(242,140,40,.15)', fill: true, tension: .3 }]
    },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false } } }
  }));
  charts.push(new Chart($('chCity'), {
    type: 'bar',
    data: {
      labels: s.byCity.map(r => r.city),
      datasets: [{ label: 'Доставок', data: s.byCity.map(r => r.cnt), backgroundColor: '#3b82f6' }]
    },
    options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false } } }
  }));
}

/* ===== Користувачі (адмін) ===== */
async function loadUsers() {
  const list = await api('/users');
  $('userRows').innerHTML = list.map(u => `<tr>
    <td>${u.id}</td><td>${esc(u.login)}</td><td>${esc(u.full_name)}</td><td>${esc(u.phone)}</td>
    <td><select onchange="setRole(${u.id}, this.value)">
      ${Object.entries(ROLE_NAMES).map(([k, n]) => `<option value="${k}" ${k === u.role ? 'selected' : ''}>${n}</option>`).join('')}
    </select></td>
    <td>${fmtDate(u.created_at)}</td>
    <td>${u.id === currentUser.id ? '' : `<button class="btn btn-danger btn-sm" onclick="delItem('users', ${u.id}, loadUsers)">Видалити</button>`}</td>
  </tr>`).join('');
}

async function setRole(id, role) {
  await api('/users/' + id, 'PUT', { role });
  loadUsers();
}

// форми додавання (адмін)
function bindForm(formId, url, reload) {
  const f = $(formId);
  if (!f) return;
  f.onsubmit = async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(f));
    try {
      await api(url, 'POST', data);
      f.reset();
      reload();
    } catch (err) { alert(err.message); }
  };
}

const loaders = { tabOrders: loadOrders, tabDrivers: loadDrivers, tabVehicles: loadVehicles, tabWh: loadWarehouses, tabStats: loadStats, tabUsers: loadUsers };

async function initPanel(roles) {
  const u = await initHeader(roles);
  if (!u) return;
  $('fStatus').innerHTML = '<option value="">Усі статуси</option>' +
    Object.entries(STATUS_NAMES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  $('mStatus').innerHTML = Object.entries(STATUS_NAMES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  $('q').oninput = loadOrders;
  $('fStatus').onchange = loadOrders;
  initTabs(tab => loaders[tab] && loaders[tab]());
  bindForm('vehicleForm', '/vehicles', loadVehicles);
  bindForm('whForm', '/warehouses', loadWarehouses);
  bindForm('userForm', '/users', loadUsers);
  if ($('whCity')) fillCities($('whCity'));
  const first = document.querySelector('.tabs button.active').dataset.tab;
  loaders[first]();
}
