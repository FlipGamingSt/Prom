const MATERIAL_TYPES = ['Плакат', 'Ценник', 'Баннер', 'Образец товара', 'Листовка'];
const STATUSES = ['Запланирована', 'Активна', 'Завершена', 'Отменена'];
const PRIORITIES = ['Обычный', 'Срочный', 'Федеральный'];
const SORT_MODES = ['Дата начала', 'Приоритет', 'Статус', 'Название'];
const FULL_ROLES = ['marketer', 'supervisor', 'admin'];
const USERS = {
  marketer: { user_id: 1, login: 'marketer', password: 'marketer', role: 'marketer', full_name: 'Петрова Анна Сергеевна' },
  supervisor: { user_id: 2, login: 'supervisor', password: 'supervisor', role: 'supervisor', full_name: 'Сидоров Павел Игоревич' },
  merch_01: { user_id: 3, login: 'merch_01', password: 'merch_01', role: 'merchandiser', full_name: 'Иванова Мария Петровна' },
  merch_02: { user_id: 4, login: 'merch_02', password: 'merch_02', role: 'merchandiser', full_name: 'Кузнецов Дмитрий Андреевич' },
  admin: { user_id: 5, login: 'admin', password: 'admin', role: 'admin', full_name: 'Администратор системы' }
};
const MERCHANDISERS = [USERS.merch_01, USERS.merch_02];
let currentUser = null;
let promotions = JSON.parse(localStorage.getItem('promo_cache') || '[]');
let queue = JSON.parse(localStorage.getItem('promo_queue') || '[]');
let editingId = null;

function $(id) { return document.getElementById(id); }
function isFull() { return currentUser && FULL_ROLES.includes(currentUser.role); }
function nowIso() { return new Date().toISOString(); }
function today() { return new Date().toISOString().slice(0, 10); }
function saveLocal() {
  localStorage.setItem('promo_cache', JSON.stringify(promotions));
  localStorage.setItem('promo_queue', JSON.stringify(queue));
}
function config() {
  return {
    url: localStorage.getItem('SUPABASE_URL') || (window.PROMO_CONFIG && window.PROMO_CONFIG.supabaseUrl) || '',
    key: localStorage.getItem('SUPABASE_KEY') || (window.PROMO_CONFIG && window.PROMO_CONFIG.supabaseKey) || ''
  };
}
function setCloud(text, ok=false) { $('cloudState').textContent = text; $('cloudState').className = ok ? 'ok' : ''; }
function fillSelect(id, values, prefix) {
  const el = $(id); el.innerHTML = '';
  if (prefix) el.append(new Option(prefix, prefix));
  values.forEach(v => el.append(new Option(v, v)));
}
function initSelects() {
  fillSelect('statusFilter', STATUSES, 'Все');
  fillSelect('materialFilter', MATERIAL_TYPES, 'Все типы');
  fillSelect('priorityFilter', PRIORITIES, 'Все приоритеты');
  fillSelect('sortMode', SORT_MODES);
  fillSelect('material_type', MATERIAL_TYPES);
  fillSelect('status', STATUSES);
  fillSelect('priority', PRIORITIES);
  const m = $('merchandiser_id'); m.innerHTML = '';
  MERCHANDISERS.forEach(u => m.append(new Option(`${u.user_id} - ${u.full_name}`, String(u.user_id))));
}
async function supabaseFetch(table, options={}) {
  const c = config();
  if (!c.url || !c.key) throw new Error('Supabase не настроен');
  const path = options.path || '';
  const res = await fetch(`${c.url.replace(/\/$/, '')}/rest/v1/${table}${path}`, {
    method: options.method || 'GET',
    headers: {
      'apikey': c.key,
      'Authorization': `Bearer ${c.key}`,
      'Content-Type': 'application/json; charset=utf-8',
      'Accept': 'application/json',
      ...(options.headers || {})
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  if (!res.ok) throw new Error(await res.text());
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
async function pullCloud() {
  let path = '?select=*&deleted=eq.0&order=start_date.asc';
  if (!isFull()) path += `&merchandiser_id=eq.${currentUser.user_id}`;
  const rows = await supabaseFetch('promotions', { path });
  rows.forEach(remote => {
    const i = promotions.findIndex(p => p.promo_id === remote.promo_id);
    if (i < 0) promotions.push(remote);
    else if (new Date(remote.updated_at) >= new Date(promotions[i].updated_at || '1970-01-01')) promotions[i] = remote;
  });
  saveLocal();
  return rows.length;
}
async function pushQueue() {
  let sent = 0;
  const remain = [];
  for (const op of queue) {
    try {
      if (op.operation === 'upsert' || op.operation === 'status') {
        await supabaseFetch('promotions', {
          method: 'POST',
          path: '?on_conflict=promo_id',
          headers: { 'Prefer': 'resolution=merge-duplicates' },
          body: op.payload
        });
        sent++;
      } else if (op.operation === 'delete') {
        await supabaseFetch('promotions', {
          method: 'PATCH',
          path: `?promo_id=eq.${encodeURIComponent(op.entity_id)}`,
          body: { deleted: 1, updated_at: op.payload.updated_at || nowIso() }
        });
        sent++;
      }
    } catch (e) { remain.push(op); }
  }
  queue = remain; saveLocal();
  return sent;
}
async function sync() {
  try {
    const sent = await pushQueue();
    const got = await pullCloud();
    setCloud(`облако: Supabase; отправлено ${sent}; принято ${got}`, true);
    renderList();
  } catch (e) {
    setCloud('облако: offline/не настроено, изменения сохранены локально');
    renderList();
  }
}
function login() {
  const u = USERS[$('login').value.trim()];
  if (!u || u.password !== $('password').value.trim()) { alert('Неверный логин или пароль'); return; }
  currentUser = u;
  $('loginScreen').classList.add('hidden');
  $('appScreen').classList.remove('hidden');
  $('userTitle').textContent = `${u.full_name} (${u.role})`;
  $('addBtn').disabled = !isFull();
  sync();
}
function filteredRows() {
  const kw = $('keyword').value.trim().toLowerCase();
  let rows = promotions.filter(p => !Number(p.deleted || 0));
  if (!isFull()) rows = rows.filter(p => Number(p.merchandiser_id) === Number(currentUser.user_id));
  if (kw) rows = rows.filter(p => [p.promo_id, p.title, p.stores_text, p.external_comment, p.internal_comment].join(' ').toLowerCase().includes(kw));
  if ($('statusFilter').value !== 'Все') rows = rows.filter(p => p.status === $('statusFilter').value);
  if ($('materialFilter').value !== 'Все типы') rows = rows.filter(p => p.material_type === $('materialFilter').value);
  if ($('priorityFilter').value !== 'Все приоритеты') rows = rows.filter(p => p.priority === $('priorityFilter').value);
  const pri = {'Федеральный': 1, 'Срочный': 2, 'Обычный': 3};
  const mode = $('sortMode').value;
  rows.sort((a,b) => {
    if (mode === 'Приоритет') return (pri[a.priority] || 9) - (pri[b.priority] || 9) || String(a.start_date).localeCompare(String(b.start_date));
    if (mode === 'Статус') return String(a.status).localeCompare(String(b.status));
    if (mode === 'Название') return String(a.title).localeCompare(String(b.title));
    return String(a.start_date).localeCompare(String(b.start_date));
  });
  return rows;
}
function renderList() {
  const list = $('list'); list.innerHTML = '';
  const rows = filteredRows();
  if (!rows.length) { list.innerHTML = '<div class="card">Записей не найдено</div>'; return; }
  rows.forEach(p => {
    const div = document.createElement('div'); div.className = 'list-item';
    div.innerHTML = `<div class="list-title">${p.promo_id} — ${escapeHtml(p.title)}</div>
      <span class="badge">${p.material_type}</span><span class="badge">${p.status}</span><span class="badge">${p.priority}</span>
      <div>${p.start_date} — ${p.end_date}</div><div>${escapeHtml(p.stores_text || '')}</div>`;
    div.onclick = () => openEdit(p.promo_id);
    list.appendChild(div);
  });
}
function escapeHtml(s) { return String(s || '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c])); }
function generateId() {
  const d = new Date();
  const prefix = `АК-${String(d.getFullYear()).slice(2)}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
  const count = promotions.filter(p => String(p.promo_id).startsWith(prefix)).length + 1;
  return `${prefix}-${String(count).padStart(3,'0')}`;
}
function showEdit(show) {
  $('appScreen').classList.toggle('hidden', show);
  $('editScreen').classList.toggle('hidden', !show);
}
function setFullDisabled(disabled) {
  ['title','material_type','priority','start_date','end_date','stores_text','merchandiser_id','internal_comment','legal_flag','supply_flag'].forEach(id => $(id).disabled = disabled);
  $('deleteBtn').disabled = disabled || !editingId;
}
function openEdit(id) {
  const p = promotions.find(x => x.promo_id === id);
  if (!p) return;
  editingId = id;
  $('editTitle').textContent = `Карточка ${id}`;
  ['promo_id','title','material_type','status','priority','start_date','end_date','stores_text','merchandiser_id','internal_comment','external_comment','legal_flag','supply_flag']
    .forEach(k => { $(k).value = p[k] ?? ''; });
  $('legal_flag').value = String(Number(p.legal_flag || 0));
  $('supply_flag').value = String(Number(p.supply_flag || 0));
  setFullDisabled(!isFull());
  showEdit(true);
}
function addNew() {
  if (!isFull()) { alert('Добавление доступно маркетологу, супервайзеру или администратору'); return; }
  editingId = null;
  $('editTitle').textContent = 'Новая акция';
  $('promo_id').value = 'будет создан автоматически';
  $('title').value = '';
  $('material_type').value = MATERIAL_TYPES[0];
  $('status').value = STATUSES[0];
  $('priority').value = PRIORITIES[0];
  $('start_date').value = today(); $('end_date').value = today();
  $('stores_text').value = ''; $('merchandiser_id').value = '3';
  $('internal_comment').value = ''; $('external_comment').value = '';
  $('legal_flag').value = '0'; $('supply_flag').value = '0';
  setFullDisabled(false); showEdit(true);
}
function collectForm() {
  const promo_id = editingId || generateId();
  return {
    promo_id,
    title: $('title').value.trim(),
    material_type: $('material_type').value,
    status: $('status').value,
    priority: $('priority').value,
    start_date: $('start_date').value,
    end_date: $('end_date').value,
    stores_text: $('stores_text').value.trim(),
    merchandiser_id: Number($('merchandiser_id').value),
    internal_comment: $('internal_comment').value.trim(),
    external_comment: $('external_comment').value.trim(),
    legal_flag: Number($('legal_flag').value),
    supply_flag: Number($('supply_flag').value),
    deleted: 0,
    updated_at: nowIso()
  };
}
function validate(p, isNew) {
  if (!p.title) return 'Название акции не должно быть пустым.';
  if (p.title.length > 100) return 'Название не должно превышать 100 символов.';
  if (new Date(p.end_date) < new Date(p.start_date)) return 'Дата окончания не может быть раньше даты начала.';
  if (isNew && (p.start_date < today() || p.end_date < today())) return 'Для новой акции даты не должны быть в прошлом.';
  if (p.stores_text.length > 200) return 'Список магазинов не должен превышать 200 символов.';
  return '';
}
async function saveEdit() {
  let p;
  if (isFull()) {
    p = collectForm();
    const error = validate(p, !editingId);
    if (error) { alert(error); return; }
  } else {
    p = promotions.find(x => x.promo_id === editingId);
    p.status = $('status').value;
    p.external_comment = $('external_comment').value.slice(0, 200);
    p.updated_at = nowIso();
  }
  const i = promotions.findIndex(x => x.promo_id === p.promo_id);
  if (i >= 0) promotions[i] = p; else promotions.push(p);
  queue.push({entity_name:'promotions', entity_id:p.promo_id, operation:'upsert', payload:p, updated_at:p.updated_at});
  saveLocal(); showEdit(false); await sync();
}
async function deleteEdit() {
  if (!editingId || !isFull() || !confirm('Удалить акцию?')) return;
  const p = promotions.find(x => x.promo_id === editingId);
  if (p) { p.deleted = 1; p.updated_at = nowIso(); queue.push({entity_name:'promotions', entity_id:p.promo_id, operation:'delete', payload:p}); }
  saveLocal(); showEdit(false); await sync();
}
function analytics() {
  const rows = filteredRows();
  const count = f => rows.reduce((m,p) => (m[p[f]]=(m[p[f]]||0)+1,m),{});
  const fmt = o => Object.entries(o).map(([k,v]) => `- ${k}: ${v}`).join('\n') || '- нет данных';
  const done = rows.filter(p => p.status === 'Завершена').length;
  alert(`Всего акций: ${rows.length}\nЗавершено: ${done} (${rows.length ? Math.round(done/rows.length*100) : 0}%)\n\nПо статусам:\n${fmt(count('status'))}\n\nПо типам:\n${fmt(count('material_type'))}\n\nПо приоритетам:\n${fmt(count('priority'))}`);
}
function settings() {
  const c = config();
  const url = prompt('SUPABASE_URL', c.url || '');
  if (url === null) return;
  const key = prompt('SUPABASE_KEY / anon key', c.key || '');
  if (key === null) return;
  localStorage.setItem('SUPABASE_URL', url.trim());
  localStorage.setItem('SUPABASE_KEY', key.trim());
  sync();
}
function bind() {
  initSelects();
  $('loginBtn').onclick = login;
  $('logoutBtn').onclick = () => location.reload();
  $('syncBtn').onclick = sync;
  $('settingsBtn').onclick = settings;
  $('applyBtn').onclick = renderList;
  $('addBtn').onclick = addNew;
  $('analyticsBtn').onclick = analytics;
  $('saveBtn').onclick = saveEdit;
  $('deleteBtn').onclick = deleteEdit;
  $('backBtn').onclick = () => showEdit(false);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./service-worker.js').catch(() => {});
  setCloud(config().url ? 'облако: Supabase настроен' : 'облако: настройте Supabase');
}
bind();
