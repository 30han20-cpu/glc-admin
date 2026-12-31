/* =========================================================
   إدارة مدرسة الدهانات والديكورات الحديثة — تطبيق الإدارة
   واجهة واحدة تشتغل على أندرويد (APK) وآيفون (PWA) وويندوز (تطبيق مثبت)
   البيانات: نفس قاعدة بيانات الموقع (Supabase) بنفس الحسابات
   ========================================================= */

/* ===== 1) الإعدادات ===== */
const SUPABASE_URL = 'https://rdayrbnpeoariyogdynz.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJkYXlyYm5wZW9hcml5b2dkeW56Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc0OTk4NDksImV4cCI6MjExMzA3NTg0OX0.l9iX2MdjEUNN8ckff1oxCL1tFGKJ8CJq5DQUNNX4F7U';

const ADMIN_ROLES = ['admin', 'glc', 'mp'];
const TOKEN_KEY = 'glc_admin_token_v1';
const ACCOUNT_KEY = 'glc_admin_account_v1';

/* ===== 2) الحالة ===== */
const State = {
  token: null,
  account: null,
  bookings: [],
  accounts: [],
  stats: { booked: 0, capacity: 200, isOpen: true },
  checkins: [],          // {id, bookingId, code, nid, name, ts, status, photo}
  posts: [],
  online: navigator.onLine,
  view: 'home',
  snapshotAt: 0
};

/* ===== 3) أدوات عامة ===== */
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

function toLatinDigits(input) {
  return String(input == null ? '' : input)
    .replace(/[٠-٩]/g, d => String(AR_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, d => String(FA_DIGITS.indexOf(d)));
}

/* يستخرج الرقم القومي (14 رقم) من أي نص قادم من الباركود */
function extractNationalId(raw) {
  const latin = toLatinDigits(raw).replace(/[^0-9]/g, '');
  if (latin.length === 14) return latin;
  const match = latin.match(/\d{14}/);
  return match ? match[0] : null;
}

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  try {
    return d.toLocaleString('ar-EG', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (e) { return d.toLocaleString(); }
}

function fmtDay(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  try { return d.toLocaleDateString('ar-EG', { day: '2-digit', month: '2-digit', year: 'numeric' }); }
  catch (e) { return d.toLocaleDateString(); }
}

function isToday(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return false;
  const n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}

let toastTimer = null;
function toast(msg, kind) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast' + (kind ? ' ' + kind : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast hidden'; }, 3200);
}

/* ===== 4) تخزين محلي (IndexedDB) ===== */
const DB_NAME = 'glc_admin_db';
const DB_VERSION = 1;
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('checkins')) db.createObjectStore('checkins', { keyPath: 'id', autoIncrement: true });
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function idbPut(store, value, key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    const req = key === undefined ? os.put(value) : os.put(value, key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(store, key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbAll(store) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function idbDelete(store, key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const req = tx.objectStore(store).delete(key);
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
}

/* ===== 5) الاتصال بقاعدة البيانات (نفس دوال الموقع) ===== */
async function rpc(name, params) {
  const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/' + name, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': 'Bearer ' + SUPABASE_ANON_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(params || {})
  });
  const text = await res.text();
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
  if (!res.ok) {
    const err = new Error((data && (data.message || data.hint || data.error)) || ('HTTP ' + res.status));
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function isNetworkError(err) {
  return !err || err instanceof TypeError || err.status === undefined || err.status === 0;
}

function isMissingFunction(err) {
  return err && (err.status === 404 || (err.data && (err.data.code === 'PGRST202' || err.data.code === '42883')));
}

/* ===== 6) تحويل صفوف قاعدة البيانات ===== */
function bookingFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: String(row.code == null ? '' : row.code),
    name: row.name || '',
    nationalId: row.national_id || '',
    nidDigits: toLatinDigits(row.national_id || '').replace(/[^0-9]/g, ''),
    phone: row.phone || '',
    glcId: row.glc_id || '',
    createdAt: row.created_at || ''
  };
}

function accountFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.full_name || row.specialty || 'حساب',
    specialty: row.specialty || '',
    role: row.role || 'member',
    email: row.email || '',
    phone: row.phone || '',
    glcId: row.glc_id || '',
    nationalId: row.national_id || '',
    createdAt: row.created_at || ''
  };
}

/* ===== 7) الجلسة ===== */
async function doLogin(identifier, password) {
  const data = await rpc('app_login', { p_identifier: identifier, p_password: password });
  if (!data || data.status !== 'ok') {
    return { ok: false, message: (data && data.message) || 'تعذّر تسجيل الدخول.' };
  }
  const account = accountFromRow(data.account);
  if (!ADMIN_ROLES.includes(account.role)) {
    return { ok: false, message: 'الحساب ده مش حساب إدارة. الأبلكيشن للإدارة فقط.' };
  }
  State.token = data.token;
  State.account = account;
  localStorage.setItem(TOKEN_KEY, data.token);
  localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account));
  return { ok: true, account };
}

async function restoreSession() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return false;
  try {
    const data = await rpc('app_session', { p_token: token });
    if (!data || data.status !== 'ok') { clearSession(); return false; }
    const account = accountFromRow(data.account);
    if (!ADMIN_ROLES.includes(account.role)) { clearSession(); return false; }
    State.token = token;
    State.account = account;
    return true;
  } catch (err) {
    if (isNetworkError(err)) {
      // بدون نت: نكمل بالحساب المحفوظ حتى يرجع الاتصال
      try {
        const cached = JSON.parse(localStorage.getItem(ACCOUNT_KEY) || 'null');
        if (cached && ADMIN_ROLES.includes(cached.role)) {
          State.token = token;
          State.account = cached;
          State.online = false;
          return true;
        }
      } catch (e) { /* ignore */ }
    }
    clearSession();
    return false;
  }
}

function clearSession() {
  State.token = null;
  State.account = null;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(ACCOUNT_KEY);
}

async function doLogout() {
  const token = State.token;
  clearSession();
  if (token) { try { await rpc('app_logout', { p_token: token }); } catch (e) { /* ignore */ } }
  renderLogin();
}

/* ===== 8) تحميل البيانات ===== */
async function loadStats() {
  try {
    const data = await rpc('app_public_stats', {});
    State.stats = {
      booked: Number((data && data.booked) || 0),
      capacity: Number((data && data.capacity) || 200),
      isOpen: (data && data.is_open) !== false
    };
    State.online = true;
  } catch (err) {
    if (isNetworkError(err)) State.online = false;
  }
}

async function loadAdminData() {
  if (!State.token) return;
  try {
    const data = await rpc('app_admin_data', { p_token: State.token });
    if (!data || data.status !== 'ok') throw new Error((data && data.message) || 'مش مصرح.');
    State.bookings = (data.bookings || []).map(bookingFromRow);
    State.accounts = (data.accounts || []).map(accountFromRow);
    State.snapshotAt = Date.now();
    State.online = true;
    await idbPut('kv', { bookings: State.bookings, accounts: State.accounts, at: State.snapshotAt }, 'snapshot');
  } catch (err) {
    if (isNetworkError(err) || err.status === 401 || err.status === 403) {
      State.online = false;
      const snap = await idbGet('kv', 'snapshot');
      if (snap) {
        State.bookings = snap.bookings || [];
        State.accounts = snap.accounts || [];
        State.snapshotAt = snap.at || 0;
      }
    } else {
      throw err;
    }
  }
}

async function loadCheckins() {
  State.checkins = (await idbAll('checkins')) || [];
}

async function loadPosts() {
  try {
    const data = await rpc('app_content_list', {});
    State.posts = Array.isArray(data) ? data : (data && data.items) || [];
  } catch (err) {
    if (isMissingFunction(err)) { State.posts = null; return; }   // الميزة لسه مش مفعّلة على السيرفر
    if (isNetworkError(err)) { State.posts = (await idbGet('kv', 'posts')) || []; return; }
    State.posts = [];
  }
  try { await idbPut('kv', State.posts, 'posts'); } catch (e) { /* ignore */ }
}
/* ===== 9) شاشة الدخول ===== */
function renderLogin(message) {
  const app = $('#app');
  app.innerHTML = `
    <div class="main" style="padding-top:34px">
      <div style="text-align:center;margin-bottom:18px">
        <img src="./icon-192.png" alt="" style="width:78px;height:78px;border-radius:20px;box-shadow:0 10px 30px rgba(0,0,0,.45)" />
        <div style="font-size:19px;font-weight:900;margin-top:12px">إدارة مدرسة الدهانات</div>
        <div class="sub" style="margin-top:4px">أبلكيشن الإدارة — إفطار رمضان 2027</div>
      </div>
      <div class="card">
        <label class="fl" for="lg-id">الإيميل أو رقم التليفون أو رقم ID GLC</label>
        <input id="lg-id" type="text" inputmode="email" autocomplete="username" placeholder="مثال: 30han20@gmail.com" />
        <label class="fl" for="lg-pass">كلمة المرور</label>
        <input id="lg-pass" type="password" autocomplete="current-password" placeholder="كلمة المرور" />
        <div id="lg-msg">${message ? `<div class="err">${esc(message)}</div>` : ''}</div>
        <div style="margin-top:14px"><button class="btn" id="lg-btn">دخول</button></div>
        <div class="hint">نفس حسابك على موقع المدرسة. الأبلكيشن للحسابات الإدارية فقط (الإدارة / GLC / MP Define).</div>
      </div>
      <div class="footer-note">مدرسة الدهانات والديكورات الحديثة — برعاية GLC Paints</div>
    </div>`;
  app.classList.remove('hidden');
  $('#boot').classList.add('hidden');

  const submit = async () => {
    const id = $('#lg-id').value.trim();
    const pass = $('#lg-pass').value;
    if (!id || !pass) { $('#lg-msg').innerHTML = '<div class="err">اكتب البيانات الأول.</div>'; return; }
    const btn = $('#lg-btn');
    btn.disabled = true; btn.textContent = 'بيدخل…';
    try {
      const res = await doLogin(id, pass);
      if (!res.ok) {
        $('#lg-msg').innerHTML = `<div class="err">${esc(res.message)}</div>`;
        btn.disabled = false; btn.textContent = 'دخول';
        return;
      }
      await bootApp();
    } catch (err) {
      const msg = isNetworkError(err) ? 'مفيش اتصال بالإنترنت. جرّب تاني لما الشبكة ترجع.' : (err.message || 'خطأ غير معروف.');
      $('#lg-msg').innerHTML = `<div class="err">${esc(msg)}</div>`;
      btn.disabled = false; btn.textContent = 'دخول';
    }
  };
  $('#lg-btn').addEventListener('click', submit);
  $('#lg-pass').addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
}

/* ===== 10) الهيكل الأساسي ===== */
const VIEWS = [
  { id: 'home', label: 'الرئيسية', icon: '🏠' },
  { id: 'scan', label: 'التحضير', icon: '📷' },
  { id: 'list', label: 'الكشف', icon: '📋' },
  { id: 'content', label: 'المحتوى', icon: '📣' },
  { id: 'settings', label: 'الإعدادات', icon: '⚙️' }
];

function renderShell() {
  const app = $('#app');
  app.innerHTML = `
    <div class="topbar">
      <img src="./icon-192.png" alt="" />
      <div>
        <div class="t1">إدارة مدرسة الدهانات</div>
        <div class="t2" id="who">${esc(State.account ? State.account.name : '')}</div>
      </div>
      <div class="spacer"></div>
      <span class="pill ${State.online ? 'on' : 'off'}" id="netpill">${State.online ? 'متصل' : 'أوفلاين'}</span>
    </div>
    <div id="view" class="main"></div>
    <div class="nav">
      ${VIEWS.map(v => `<button data-nav="${v.id}" class="${State.view === v.id ? 'active' : ''}"><span class="ic">${v.icon}</span><span>${v.label}</span></button>`).join('')}
    </div>`;
  app.classList.remove('hidden');
  $('#boot').classList.add('hidden');
  $$('[data-nav]').forEach(btn => btn.addEventListener('click', () => go(btn.getAttribute('data-nav'))));
  renderView();
}

function go(view) {
  if (State.view === 'scan' && view !== 'scan') stopCamera();
  State.view = view;
  $$('[data-nav]').forEach(btn => btn.classList.toggle('active', btn.getAttribute('data-nav') === view));
  renderView();
}

function setNetPill() {
  const el = $('#netpill');
  if (!el) return;
  el.className = 'pill ' + (State.online ? 'on' : 'off');
  el.textContent = State.online ? 'متصل' : 'أوفلاين';
}

function renderView() {
  if (State.view === 'home') return viewHome();
  if (State.view === 'scan') return viewScan();
  if (State.view === 'list') return viewList();
  if (State.view === 'content') return viewContent();
  if (State.view === 'settings') return viewSettings();
}

/* ===== 11) الرئيسية ===== */
function attendedCount() {
  return State.checkins.length;
}

function todayCheckins() {
  return State.checkins.filter(c => isToday(c.ts));
}

function viewHome() {
  const booked = State.bookings.length || State.stats.booked;
  const cap = State.stats.capacity || 200;
  const attended = attendedCount();
  const today = todayCheckins().length;
  const pending = State.checkins.filter(c => c.status === 'pending').length;

  $('#view').innerHTML = `
    <div class="h1">أهلاً ${esc((State.account && State.account.name) || '')}</div>
    <div class="grid2">
      <div class="stat"><div class="n">${booked}</div><div class="l">مسجل في الإفطار</div></div>
      <div class="stat"><div class="n">${attended}</div><div class="l">حضر (اتسجل تحضير)</div></div>
      <div class="stat"><div class="n">${today}</div><div class="l">حضور النهاردة</div></div>
      <div class="stat"><div class="n">${Math.max(cap - booked, 0)}</div><div class="l">مقاعد فاضلة من ${cap}</div></div>
    </div>
    ${pending ? `<div class="okbox" style="margin-top:12px">فيه ${pending} تحضير متسجل أوفلاين ومستني رفع. ارفعهم من الإعدادات أو أول ما الشبكة ترجع.</div>` : ''}
    ${!State.online ? `<div class="err" style="margin-top:12px">أوفلاين: شغال على نسخة محفوظة من الكشف. التحضير بيتسجل على الجهاز ويترفع لما النت يرجع.</div>` : ''}
    <div class="h2">إجراءات سريعة</div>
    <div class="grid2">
      <button class="btn" data-act="scan">مسح باركود وتسجيل حضور</button>
      <button class="btn soft" data-act="list">كشف المسجلين</button>
    </div>
    <div class="h2">حالة التسجيل</div>
    <div class="card">
      <div class="row" style="justify-content:space-between">
        <div>
          <div style="font-weight:900">${State.stats.isOpen ? 'التسجيل مفتوح' : 'التسجيل مقفول'}</div>
          <div class="sub">عدد المقاعد: ${cap} — المسجلين: ${booked}</div>
        </div>
        <span class="pill ${State.stats.isOpen ? 'on' : 'off'}">${State.stats.isOpen ? 'مفتوح' : 'مقفول'}</span>
      </div>
    </div>
    <div class="h2">آخر التحضيرات</div>
    <div id="home-checkins"></div>
    <div class="footer-note">آخر تحديث للبيانات: ${State.snapshotAt ? fmtTime(State.snapshotAt) : 'لسه'}</div>`;

  const recent = State.checkins.slice().sort((a, b) => new Date(b.ts) - new Date(a.ts)).slice(0, 6);
  $('#home-checkins').innerHTML = recent.length ? recent.map(c => `
    <div class="item" data-checkin="${c.id}">
      <div class="av">${esc((c.name || '?').trim().charAt(0))}</div>
      <div class="mid">
        <div class="nm">${esc(c.name || 'غير معروف')}</div>
        <div class="mt">${esc(c.code || '')} • ${fmtTime(c.ts)}</div>
      </div>
      <span class="tag ${c.status === 'pending' ? 'pend' : 'done'}">${c.status === 'pending' ? 'مستني رفع' : 'مرفوع'}</span>
    </div>`).join('') : '<div class="sub">لسه مفيش تحضير.</div>';

  $$('[data-act]').forEach(b => b.addEventListener('click', () => go(b.getAttribute('data-act'))));
}

/* ===== 12) كشف المسجلين ===== */
let listQuery = '';

function findCheckin(booking) {
  return State.checkins.find(c => (booking.id && c.bookingId === booking.id) || (booking.nationalId && c.nid === booking.nationalId)) || null;
}

function viewList() {
  const q = listQuery.trim().toLowerCase();
  const rows = State.bookings.filter(b => {
    if (!q) return true;
    return [b.name, b.code, b.phone, b.nationalId, b.glcId].join(' ').toLowerCase().includes(q);
  });

  $('#view').innerHTML = `
    <div class="h1">كشف المسجلين</div>
    <div class="row" style="margin-bottom:10px">
      <input id="lst-q" type="search" placeholder="ابحث بالاسم أو الكود أو التليفون أو الرقم القومي" value="${esc(listQuery)}" />
    </div>
    <div class="row" style="margin-bottom:12px">
      <button class="btn soft sm" id="lst-refresh">تحديث من السيرفر</button>
      <button class="btn soft sm" id="lst-export">تصدير CSV</button>
    </div>
    <div class="sub" style="margin-bottom:10px">${rows.length} من ${State.bookings.length} مسجل${State.snapshotAt ? ' • نسخة محفوظة ' + fmtTime(State.snapshotAt) : ''}</div>
    <div id="lst-body"></div>`;

  $('#lst-body').innerHTML = rows.length ? rows.map(b => {
    const chk = findCheckin(b);
    return `<div class="item" data-bid="${esc(b.id || b.code)}">
      <div class="av">${esc((b.name || '?').trim().charAt(0))}</div>
      <div class="mid">
        <div class="nm">${esc(b.name || 'بدون اسم')}</div>
        <div class="mt">كود ${esc(b.code)} • ${esc(b.phone || 'بدون تليفون')}</div>
      </div>
      <span class="tag ${chk ? (chk.status === 'pending' ? 'pend' : 'done') : ''}">${chk ? (chk.status === 'pending' ? 'حضر • مستني رفع' : 'حضر') : 'لم يحضر'}</span>
    </div>`;
  }).join('') : '<div class="sub">مفيش نتايج.</div>';

  $('#lst-q').addEventListener('input', e => { listQuery = e.target.value; viewList(); $('#lst-q').focus(); });
  $('#lst-refresh').addEventListener('click', async () => {
    try { await loadAdminData(); await loadStats(); viewList(); toast('تم تحديث الكشف'); }
    catch (err) { toast(isNetworkError(err) ? 'مفيش اتصال' : (err.message || 'تعذّر التحديث'), 'bad'); }
  });
  $('#lst-export').addEventListener('click', exportCsv);
  $$('[data-bid]').forEach(el => el.addEventListener('click', () => {
    const b = State.bookings.find(x => (x.id || x.code) === el.getAttribute('data-bid'));
    if (b) openBookingSheet(b);
  }));
}

function exportCsv() {
  const head = ['كود الحجز', 'الاسم', 'الرقم القومي', 'التليفون', 'ID GLC', 'وقت التسجيل', 'الحضور'];
  const lines = [head.join(',')];
  State.bookings.forEach(b => {
    const chk = findCheckin(b);
    const cells = [b.code, b.name, b.nationalId, b.phone, b.glcId, fmtTime(b.createdAt), chk ? fmtTime(chk.ts) : 'لم يحضر'];
    lines.push(cells.map(v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"').join(','));
  });
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'كشف-مسجلي-الافطار-' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('تم تصدير الكشف');
}

/* ===== 13) بطاقة المسجل (تفاصيل / تعديل / حذف) ===== */
function openBookingSheet(booking) {
  const chk = findCheckin(booking);
  const photoKey = 'photo:' + (booking.nationalId || booking.code);
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.innerHTML = `
    <div class="body">
      <div class="grab"></div>
      <div class="h1" style="margin-bottom:6px">${esc(booking.name || 'بدون اسم')}</div>
      <div class="sub">كود الحجز: ${esc(booking.code)} • ${chk ? 'حضر ' + fmtTime(chk.ts) : 'لم يحضر'}</div>
      <div class="photo-box" style="margin-top:14px">
        <div class="ph" id="sh-photo">صورة</div>
        <div style="flex:1">
          <button class="btn soft sm" id="sh-take">تصوير صورة المسجل</button>
          <div class="hint">الصورة تتحفظ على الجهاز وترفع مع التحضير.</div>
        </div>
      </div>
      <label class="fl">الاسم</label>
      <input id="sh-name" type="text" value="${esc(booking.name)}" />
      <label class="fl">الرقم القومي</label>
      <input id="sh-nid" type="tel" inputmode="numeric" value="${esc(booking.nationalId)}" />
      <label class="fl">التليفون</label>
      <input id="sh-phone" type="tel" value="${esc(booking.phone)}" />
      <label class="fl">ID GLC</label>
      <input id="sh-glc" type="text" value="${esc(booking.glcId)}" />
      <div class="row" style="margin-top:16px">
        <button class="btn" id="sh-save">حفظ التعديل</button>
        <button class="btn bad" id="sh-del">حذف</button>
      </div>
      <div class="row" style="margin-top:8px">
        <button class="btn ok" id="sh-checkin" ${chk ? 'disabled' : ''}>${chk ? 'مسجل حضور بالفعل' : 'تسجيل الحضور'}</button>
        <button class="btn ghost" id="sh-close">إغلاق</button>
      </div>
      <div id="sh-msg"></div>
    </div>`;
  document.body.appendChild(sheet);
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.remove(); });
  $('#sh-close', sheet).addEventListener('click', () => sheet.remove());

  (async () => {
    const media = await idbGet('media', photoKey);
    if (media && media.blob) {
      const url = URL.createObjectURL(media.blob);
      $('#sh-photo', sheet).innerHTML = `<img src="${url}" alt="" />`;
    }
  })();

  $('#sh-take', sheet).addEventListener('click', () => pickPhoto(async blob => {
    await idbPut('media', { key: photoKey, blob, at: Date.now() });
    $('#sh-photo', sheet).innerHTML = `<img src="${URL.createObjectURL(blob)}" alt="" />`;
    toast('تم حفظ الصورة على الجهاز');
  }));

  $('#sh-save', sheet).addEventListener('click', async () => {
    const patch = {
      name: $('#sh-name', sheet).value.trim(),
      nationalId: toLatinDigits($('#sh-nid', sheet).value).replace(/\D/g, ''),
      phone: toLatinDigits($('#sh-phone', sheet).value).trim(),
      glcId: $('#sh-glc', sheet).value.trim()
    };
    try {
      const data = await rpc('app_admin_update_booking', {
        p_token: State.token, p_id: booking.id, p_name: patch.name,
        p_national_id: patch.nationalId, p_phone: patch.phone, p_glc_id: patch.glcId || null
      });
      if (!data || data.status !== 'ok') throw new Error((data && data.message) || 'تعذّر الحفظ.');
      Object.assign(booking, patch);
      sheet.remove(); viewList(); toast('تم الحفظ');
    } catch (err) {
      $('#sh-msg', sheet).innerHTML = `<div class="err">${esc(isNetworkError(err) ? 'مفيش اتصال. التعديل محتاج نت.' : (err.message || 'خطأ'))}</div>`;
    }
  });

  $('#sh-del', sheet).addEventListener('click', async () => {
    if (!confirm('متأكد من حذف ' + (booking.name || 'السجل') + '؟ الحذف نهائي.')) return;
    try {
      const data = await rpc('app_admin_delete_booking', { p_token: State.token, p_id: booking.id });
      if (!data || data.status !== 'ok') throw new Error((data && data.message) || 'تعذّر الحذف.');
      State.bookings = State.bookings.filter(b => b.id !== booking.id);
      sheet.remove(); viewList(); toast('تم الحذف');
    } catch (err) {
      $('#sh-msg', sheet).innerHTML = `<div class="err">${esc(isNetworkError(err) ? 'مفيش اتصال.' : (err.message || 'خطأ'))}</div>`;
    }
  });

  $('#sh-checkin', sheet).addEventListener('click', async () => {
    await registerCheckin(booking, { source: 'manual' });
    sheet.remove();
  });
}

/* اختيار صورة من الكاميرا أو الألبوم وضغطها */
function pickPhoto(onDone) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.setAttribute('capture', 'environment');
  input.style.display = 'none';
  document.body.appendChild(input);
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    input.remove();
    if (!file) return;
    try { onDone(await compressImage(file)); } catch (e) { toast('تعذّر قراءة الصورة', 'bad'); }
  });
  input.click();
}

function compressImage(file, maxSide) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const limit = maxSide || 900;
      const scale = Math.min(1, limit / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(b => b ? resolve(b) : reject(new Error('blob')), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('img')); };
    img.src = url;
  });
}
/* ===== 14) شاشة التحضير بالباركود ===== */
let camStream = null;
let camLoop = null;
let camRunning = false;
let lastScanAt = 0;
let currentResult = null;
let scanMode = 'id';           // 'id' = باركود ضهر البطاقة (PDF417) | 'card' = QR كارت الدعوة
let scanBusy = false;          // فيه قراءة شغالة دلوقتي

/* صيغ الباركود اللي الماسح بيدور عليها — zxing-cpp (WASM) بيفهم PDF417 كويس */
const WASM_FORMATS = {
  id: ['PDF417', 'CompactPDF417', 'MicroPDF417', 'Code128', 'Code39', 'Code93', 'ITF', 'Codabar', 'EAN13', 'EAN8'],
  card: ['QRCode', 'MicroQRCode', 'DataMatrix', 'Aztec', 'PDF417']
};

/* الصيغ القديمة (zxing-js) — خطة بديلة لو ملف الماسح الجديد مش اتحمّل */
function modeFormats(mode) {
  if (mode === 'card') {
    return [ZXing.BarcodeFormat.QR_CODE, ZXing.BarcodeFormat.DATA_MATRIX, ZXing.BarcodeFormat.PDF_417];
  }
  return [
    ZXing.BarcodeFormat.CODE_128, ZXing.BarcodeFormat.CODE_39, ZXing.BarcodeFormat.CODE_93,
    ZXing.BarcodeFormat.CODABAR, ZXing.BarcodeFormat.ITF,
    ZXing.BarcodeFormat.EAN_13, ZXing.BarcodeFormat.EAN_8,
    ZXing.BarcodeFormat.PDF_417
  ];
}

function wasmScanner() {
  try {
    if (typeof GLCZXing !== 'undefined' && GLCZXing && typeof GLCZXing.readBarcodes === 'function') return GLCZXing;
  } catch (e) { /* مش متاح */ }
  return null;
}

/* يقرا باركود من canvas: PDF417 وQR وغيرهم عبر zxing-cpp، ويرجع {text, format} أو null */
async function decodeCanvas(canvas, mode) {
  const lib = wasmScanner();
  if (lib) {
    try {
      const img = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      const res = await lib.readBarcodes(img, {
        formats: WASM_FORMATS[mode] || WASM_FORMATS.id,
        tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true,
        maxNumberOfSymbols: 1
      });
      const hit = (res || []).filter(r => r && r.text && r.isValid !== false)[0];
      if (hit) return { text: hit.text, format: hit.format || '' };
      return null;
    } catch (e) { /* نكمل بالخطة القديمة */ }
  }
  try {
    const reader = new ZXing.MultiFormatReader();
    const hints = new Map();
    hints.set(ZXing.DecodeHintType.TRY_HARDER, true);
    hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, modeFormats(mode));
    reader.setHints(hints);
    const source = new ZXing.HTMLCanvasElementLuminanceSource(canvas);
    const bitmap = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source));
    const result = reader.decode(bitmap, hints);
    if (result && result.getText()) return { text: result.getText(), format: '' };
  } catch (e) { /* NotFound */ }
  return null;
}

/* منطقة الإطار اللي على الشاشة محوّلة لإحداثيات الفيديو الحقيقية (الفيديو معروض object-fit: cover) */
function frameRegionPx(video) {
  const vw = video.videoWidth, vh = video.videoHeight;
  const fallback = { x: Math.round(vw * 0.04), y: Math.round(vh * 0.28), w: Math.round(vw * 0.92), h: Math.round(vh * 0.44) };
  const frame = $('#scan-frame');
  const wrap = $('#scan-wrap');
  if (!frame || !wrap || !vw || !vh) return fallback;
  const fr = frame.getBoundingClientRect();
  const wr = wrap.getBoundingClientRect();
  if (!wr.width || !wr.height) return fallback;
  const scale = Math.max(wr.width / vw, wr.height / vh);
  const cropX = (vw * scale - wr.width) / 2;
  const cropY = (vh * scale - wr.height) / 2;
  const pad = 0.08; // هامش حوالين الإطار
  const w = fr.width / scale;
  const h = fr.height / scale;
  const px = Math.max(0, Math.round((fr.left - wr.left + cropX) / scale - w * pad));
  const py = Math.max(0, Math.round((fr.top - wr.top + cropY) / scale - h * pad));
  const pw = Math.min(vw - px, Math.round(w * (1 + pad * 2)));
  const ph = Math.min(vh - py, Math.round(h * (1 + pad * 2)));
  if (pw < 40 || ph < 40) return fallback;
  return { x: px, y: py, w: pw, h: ph };
}

/* يرسم جزء من الفيديو على canvas بمقياس تكبير */
function drawRegion(video, canvas, region, upscale) {
  const s = upscale || 1;
  canvas.width = Math.max(1, Math.round(region.w * s));
  canvas.height = Math.max(1, Math.round(region.h * s));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(video, region.x, region.y, region.w, region.h, 0, 0, canvas.width, canvas.height);
}

function viewScan() {
  $('#view').innerHTML = `
    <div class="h1">التحضير بالباركود</div>
    <div class="chips" id="scan-modes">
      <span class="chip ${scanMode === 'id' ? 'on' : ''}" data-mode="id">باركود البطاقة (خطي)</span>
      <span class="chip ${scanMode === 'card' ? 'on' : ''}" data-mode="card">QR الكارت</span>
    </div>
    <div class="sub" style="margin-bottom:10px" id="scan-help">${scanMode === 'id'
      ? 'وجّه الكاميرا على الباركود المستطيل (PDF417) اللي على ضهر البطاقة — هيقرا الرقم القومي.'
      : 'وجّه الكاميرا على الـQR المربع اللي على كارت الدعوة — هيقرا كود الحجز.'}</div>
    <div class="scan-wrap" id="scan-wrap">
      <video id="scan-video" playsinline muted autoplay></video>
      <div class="scan-overlay"><div class="scan-frame" id="scan-frame" style="${scanMode === 'id'
        ? 'width:86%;height:24%;border-radius:10px'
        : 'width:62%;height:auto;aspect-ratio:1/1;border-radius:18px'}"></div></div>
      <div class="scan-tip" id="scan-tip">الكاميرا مقفولة</div>
    </div>
    <div class="row" style="margin-top:10px">
      <button class="btn" id="cam-start">تشغيل الكاميرا</button>
      <button class="btn ghost" id="cam-stop">إيقاف</button>
    </div>
    <div class="row" style="margin-top:8px">
      <button class="btn soft sm" id="scan-photo">صورة الباركود</button>
      <button class="btn soft sm" id="scan-manual">إدخال يدوي</button>
      <button class="btn soft sm" id="scan-find">بحث بالاسم</button>
    </div>
    <div id="scan-result" style="margin-top:14px"></div>`;

  $$('[data-mode]').forEach(chip => chip.addEventListener('click', () => {
    scanMode = chip.getAttribute('data-mode');
    stopCamera();
    viewScan();
  }));

  $('#cam-start').addEventListener('click', startCamera);
  $('#cam-stop').addEventListener('click', stopCamera);
  $('#scan-photo').addEventListener('click', () => pickPhoto(blob => decodeImageBlob(blob)));
  $('#scan-manual').addEventListener('click', openManualEntry);
  $('#scan-find').addEventListener('click', openQuickFind);

  if (currentResult) renderScanResult(currentResult);
}

async function startCamera() {
  const video = $('#scan-video');
  if (!video) return;
  const tip = $('#scan-tip');
  const tries = [
    { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
    { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
    { video: { facingMode: { ideal: 'environment' } }, audio: false }
  ];
  camStream = null;
  for (const c of tries) {
    try { camStream = await navigator.mediaDevices.getUserMedia(c); break; } catch (e) { camStream = null; }
  }
  if (!camStream) {
    if (tip) tip.textContent = 'تعذّر تشغيل الكاميرا';
    toast('الكاميرا مش متاحة. استخدم صورة الباركود أو الإدخال اليدوي.', 'bad');
    return;
  }
  // فوكس مستمر لو الجهاز بيدعمه — مهم لباركود PDF417 الصغير
  try {
    const track = camStream.getVideoTracks()[0];
    const caps = (track && track.getCapabilities && track.getCapabilities()) || {};
    const adv = [];
    if (caps.focusMode && caps.focusMode.indexOf('continuous') >= 0) adv.push({ focusMode: 'continuous' });
    if (caps.width && caps.width.max && caps.width.max >= 1920 && video.videoWidth < 1920) {
      adv.push({ width: 1920 });
    }
    if (adv.length) await track.applyConstraints({ advanced: adv });
  } catch (e) { /* مش مشكلة */ }
  video.srcObject = camStream;
  try { await video.play(); } catch (e) { /* autoplay */ }
  if (tip) tip.textContent = scanMode === 'id' ? 'وجّه الباركود المستطيل جوه الإطار — PDF417' : 'وجّه الـQR جوه المربع';
  startDecodeLoop(video);
}

function stopCamera() {
  camRunning = false;
  if (camLoop) { cancelAnimationFrame(camLoop); camLoop = null; }
  if (camStream) { camStream.getTracks().forEach(t => t.stop()); camStream = null; }
  const video = $('#scan-video');
  if (video) video.srcObject = null;
  const tip = $('#scan-tip');
  if (tip) tip.textContent = 'الكاميرا مقفولة';
}

function startDecodeLoop(video) {
  const canvas = document.createElement('canvas');
  camRunning = true;
  let pass = 0;

  const tick = () => {
    if (!camRunning || !camStream) return;
    if (!scanBusy && video.readyState >= 2 && video.videoWidth) {
      const now = Date.now();
      if (now - lastScanAt > 200) {
        lastScanAt = now;
        pass++;
        scanOneFrame(video, canvas, pass);
      }
    }
    camLoop = requestAnimationFrame(tick);
  };
  camLoop = requestAnimationFrame(tick);
}

async function scanOneFrame(video, canvas, pass) {
  if (scanBusy) return;
  scanBusy = true;
  try {
    const vw = video.videoWidth, vh = video.videoHeight;
    // ١) منطقة الإطار، مكبّرة لو صغيرة — PDF417 محتاج دقة
    const region = frameRegionPx(video);
    drawRegion(video, canvas, region, region.w < 1100 ? 2 : 1);
    let hit = await decodeCanvas(canvas, scanMode);
    // ٢) الصورة كاملة كل تالت لقطة (لو الباركود طلع بره الإطار)
    if (!hit && pass % 3 === 0) {
      drawRegion(video, canvas, { x: 0, y: 0, w: vw, h: vh }, 1);
      hit = await decodeCanvas(canvas, scanMode);
    }
    if (hit && hit.text) {
      const tip = $('#scan-tip');
      if (tip) tip.textContent = 'تمت القراءة: ' + (hit.format || 'باركود');
      onScannedText(hit.text);
    }
  } catch (e) { /* نكمل */ } finally { scanBusy = false; }
}

function decodeImageBlob(blob) {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = async () => {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = document.createElement('canvas');
    const draw = (sx, sy, sw, sh, scale) => {
      canvas.width = Math.max(1, Math.round(sw * scale));
      canvas.height = Math.max(1, Math.round(sh * scale));
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    };
    let hit = null;
    try {
      draw(0, 0, w, h, 1);
      hit = await decodeCanvas(canvas, scanMode);
      if (!hit) {
        const cw = w * 0.92, ch = h * 0.6;
        const scale = Math.min(3, Math.max(1, 2200 / Math.max(1, cw)));
        draw(w * 0.04, h * 0.2, cw, ch, scale);
        hit = await decodeCanvas(canvas, scanMode);
      }
      if (!hit && scanMode === 'id') {
        // محاولة بصيغة QR كمان لو المستخدم مصوّر كارت مش بطاقة
        draw(0, 0, w, h, 1);
        hit = await decodeCanvas(canvas, 'card');
      }
    } catch (e) { hit = null; }
    URL.revokeObjectURL(url);
    if (hit && hit.text) { onScannedText(hit.text); return; }
    toast('مقدرتش أقرا الباركود من الصورة. جرّب صورة أوضح أو أدخل الرقم يدوي.', 'warn');
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast('تعذّر فتح الصورة', 'bad'); };
  img.src = url;
}

/* ===== 15) المطابقة مع الكشف ===== */
function digitsOf(value) {
  return toLatinDigits(value).replace(/[^0-9]/g, '');
}

function nidCandidates(raw) {
  const out = [];
  const digits = digitsOf(raw);
  if (!digits) return out;
  if (digits.length === 14) out.push(digits);
  if (digits.length > 14) {
    for (let i = 0; i + 14 <= digits.length; i++) out.push(digits.slice(i, i + 14));
  }
  // أي مقطع 14 رقم جوه النص الأصلي
  const m = toLatinDigits(raw).match(/\d{14}/g);
  if (m) m.forEach(x => out.push(x));
  return Array.from(new Set(out));
}

function findByNid(nid) {
  if (!nid) return null;
  return State.bookings.find(b => (b.nidDigits || digitsOf(b.nationalId)) === nid) || null;
}

function findByCode(code) {
  const c = String(code == null ? '' : code).trim();
  if (!c) return null;
  return State.bookings.find(b => String(b.code).trim() === c) || null;
}

async function onScannedText(text) {
  const raw = String(text == null ? '' : text).trim();
  if (!raw) return;

  if (!State.bookings.length) {
    currentResult = { type: 'nolist', raw };
    renderScanResult(currentResult);
    return;
  }

  const tryMatch = () => {
    if (raw.includes('|') || scanMode === 'card') {
      const parts = raw.split('|');
      const byCode = findByCode(parts[0]);
      if (byCode) return byCode;
      if (parts[1]) return findByNid(digitsOf(parts[1]));
      return findByCode(raw) || findByNid(digitsOf(raw));
    }
    for (const cand of nidCandidates(raw)) {
      const hit = findByNid(cand);
      if (hit) return hit;
    }
    return findByCode(raw);
  };

  let booking = tryMatch();

  if (!booking && State.online) {
    try {
      await loadAdminData();
      booking = tryMatch();
    } catch (e) { /* ignore */ }
  }

  if (!booking) {
    currentResult = { type: 'miss', raw, candidates: nidCandidates(raw) };
    renderScanResult(currentResult);
    if (navigator.vibrate) navigator.vibrate(120);
    return;
  }

  const chk = findCheckin(booking);
  currentResult = { type: chk ? 'dup' : 'hit', booking, checkin: chk, raw };
  renderScanResult(currentResult);
  if (navigator.vibrate) navigator.vibrate(chk ? [60, 40, 60] : 60);
  if (!chk) setTimeout(() => { if (currentResult && currentResult.type === 'hit') registerCheckin(booking, { source: 'scan' }); }, 600);
}

function renderScanResult(res) {
  const box = $('#scan-result');
  if (!box) return;
  if (!res) { box.innerHTML = ''; return; }

  if (res.type === 'nolist') {
    box.innerHTML = `
      <div class="result miss">
        <div class="nm">الكشف لسه مش محمّل على الجهاز</div>
        <div class="ln">النص المقروء: ${esc(res.raw)}</div>
        <div class="ln">اضغط «تحميل الكشف» وبعدها امسح تاني.</div>
      </div>
      <button class="btn" id="nl-refresh">تحميل الكشف</button>`;
    $('#nl-refresh').addEventListener('click', async () => {
      try { await loadAdminData(); toast('تم تحميل الكشف'); currentResult = null; renderScanResult(null); onScannedText(res.raw); }
      catch (e) { toast('مفيش اتصال', 'bad'); }
    });
    return;
  }

  if (res.type === 'miss') {
    box.innerHTML = `
      <div class="result miss">
        <div class="nm">مش موجود في الكشف</div>
        <div class="ln">النص المقروء: ${esc(res.raw)}</div>
        ${res.candidates && res.candidates.length ? `<div class="ln">الرقم القومي المقروء: ${esc(res.candidates[0])}</div>` : ''}
        <div class="ln">الشخص ده مش مسجل في الإفطار. راجع الكشف أو الإدارة.</div>
      </div>
      <div class="row" style="margin-top:8px">
        <button class="btn soft sm" id="miss-search">دوّر في الكشف</button>
        <button class="btn soft sm" id="miss-refresh">تحديث الكشف</button>
      </div>`;
    $('#miss-search').addEventListener('click', () => {
      listQuery = (res.candidates && res.candidates[0]) || res.raw;
      go('list');
    });
    $('#miss-refresh').addEventListener('click', async () => {
      try { await loadAdminData(); toast('تم التحديث'); onScannedText(res.raw); }
      catch (e) { toast('مفيش اتصال', 'bad'); }
    });
    return;
  }

  const b = res.booking;
  const chk = res.checkin;
  box.innerHTML = `
    <div class="result ${res.type === 'dup' ? 'dup' : 'hit'}">
      <div class="nm">${esc(b.name || 'بدون اسم')}</div>
      <div class="ln">كود الحجز: ${esc(b.code)}</div>
      <div class="ln">الرقم القومي: ${esc(b.nationalId)}</div>
      <div class="ln">التليفون: ${esc(b.phone || '—')}</div>
      ${chk ? `<div class="big">حضر قبل كده: ${fmtTime(chk.ts)}</div>` : `<div class="big">جاهز لتأكيد الحضور</div>`}
    </div>
    ${chk ? '' : `<button class="btn ok" id="res-confirm">تأكيد الحضور</button>`}
    <div class="row" style="margin-top:8px">
      <button class="btn soft sm" id="res-photo">صورة شخصية</button>
      <button class="btn soft sm" id="res-open">فتح البطاقة</button>
      <button class="btn ghost sm" id="res-clear">مسح النتيجة</button>
    </div>
    <div class="photo-box" style="margin-top:10px"><div class="ph" id="res-ph">صورة</div><div class="hint">الصورة تتحفظ على الجهاز مع التحضير.</div></div>`;

  const photoKey = 'photo:' + (b.nationalId || b.code);
  (async () => {
    const media = await idbGet('media', photoKey);
    if (media && media.blob && $('#res-ph')) $('#res-ph').innerHTML = `<img src="${URL.createObjectURL(media.blob)}" alt="" />`;
  })();

  if ($('#res-confirm')) $('#res-confirm').addEventListener('click', () => registerCheckin(b, { source: 'scan-confirm' }));
  $('#res-photo').addEventListener('click', () => pickPhoto(async blob => {
    await idbPut('media', { key: photoKey, blob, at: Date.now() });
    if ($('#res-ph')) $('#res-ph').innerHTML = `<img src="${URL.createObjectURL(blob)}" alt="" />`;
    toast('تم حفظ الصورة');
  }));
  $('#res-open').addEventListener('click', () => openBookingSheet(b));
  $('#res-clear').addEventListener('click', () => { currentResult = null; renderScanResult(null); });
}

/* ===== 16) تسجيل الحضور (أونلاين/أوفلاين) ===== */
async function registerCheckin(booking, opts) {
  const existing = findCheckin(booking);
  if (existing) { toast('الحضور مسجل بالفعل', 'warn'); return; }
  const record = {
    bookingId: booking.id,
    code: booking.code,
    nid: booking.nationalId,
    name: booking.name,
    ts: new Date().toISOString(),
    status: 'pending',
    source: (opts && opts.source) || 'scan',
    staff: State.account ? State.account.id : null,
    device: navigator.userAgent.slice(0, 80)
  };
  const id = await idbPut('checkins', record);
  record.id = id;
  State.checkins.push(record);
  toast('تم تسجيل الحضور');
  currentResult = { type: 'dup', booking, checkin: record };
  renderScanResult(currentResult);
  if (State.view === 'home') viewHome();
  if (State.view === 'list') viewList();
  syncCheckins();
}

async function syncCheckins() {
  const pending = State.checkins.filter(c => c.status === 'pending');
  if (!pending.length) return;
  for (const rec of pending) {
    try {
      const data = await rpc('app_admin_checkin', {
        p_token: State.token,
        p_booking_id: rec.bookingId,
        p_national_id: rec.nid,
        p_at: rec.ts
      });
      if (data && (data.status === 'ok' || data.status === 'exists')) {
        rec.status = 'synced';
        await idbPut('checkins', rec);
      }
    } catch (err) {
      if (isMissingFunction(err)) return;
      if (isNetworkError(err)) { State.online = false; setNetPill(); return; }
    }
  }
  if (State.view === 'home') viewHome();
  if (State.view === 'list') viewList();
}

/* ===== 17) إدخال يدوي وبحث سريع ===== */
function openManualEntry() {
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.innerHTML = `
    <div class="body">
      <div class="grab"></div>
      <div class="h1" style="margin-bottom:10px">إدخال يدوي</div>
      <input id="mn-nid" type="tel" inputmode="numeric" placeholder="الرقم القومي (14 رقم) أو كود الحجز" />
      <div class="row" style="margin-top:12px">
        <button class="btn" id="mn-go">بحث</button>
        <button class="btn ghost" id="mn-close">إلغاء</button>
      </div>
      <div id="mn-msg"></div>
    </div>`;
  document.body.appendChild(sheet);
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.remove(); });
  $('#mn-close', sheet).addEventListener('click', () => sheet.remove());
  $('#mn-go', sheet).addEventListener('click', () => {
    const value = toLatinDigits($('#mn-nid', sheet).value).trim();
    const digits = digitsOf(value);
    if (digits.length === 14) { sheet.remove(); onScannedText(digits); return; }
    if (value && findByCode(value)) { sheet.remove(); onScannedText(value); return; }
    $('#mn-msg', sheet).innerHTML = '<div class="err">اكتب 14 رقم صحيحين، أو كود حجز موجود.</div>';
  });
}

function openQuickFind() {
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.innerHTML = `
    <div class="body">
      <div class="grab"></div>
      <div class="h1" style="margin-bottom:10px">بحث عن مسجل</div>
      <input id="qf-q" type="search" placeholder="اكتب اسم أو كود أو تليفون" />
      <div id="qf-res" style="margin-top:10px;max-height:52vh;overflow:auto"></div>
      <button class="btn ghost" id="qf-close" style="margin-top:10px">إغلاق</button>
    </div>`;
  document.body.appendChild(sheet);
  const render = () => {
    const q = ($('#qf-q', sheet).value || '').trim().toLowerCase();
    const rows = !q ? [] : State.bookings.filter(b => [b.name, b.code, b.phone, b.nationalId].join(' ').toLowerCase().includes(q)).slice(0, 30);
    $('#qf-res', sheet).innerHTML = rows.length ? rows.map(b => `
      <div class="item" data-qbid="${esc(b.id || b.code)}">
        <div class="av">${esc((b.name || '?').charAt(0))}</div>
        <div class="mid"><div class="nm">${esc(b.name)}</div><div class="mt">كود ${esc(b.code)} • ${esc(b.phone || '')}</div></div>
      </div>`).join('') : '<div class="sub">اكتب حاجة للبحث.</div>';
    $$('[data-qbid]', sheet).forEach(el => el.addEventListener('click', () => {
      const b = State.bookings.find(x => (x.id || x.code) === el.getAttribute('data-qbid'));
      sheet.remove();
      if (b) { currentResult = { type: findCheckin(b) ? 'dup' : 'hit', booking: b, checkin: findCheckin(b), raw: 'بحث يدوي' }; renderScanResult(currentResult); }
    }));
  };
  $('#qf-q', sheet).addEventListener('input', render);
  render();
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.remove(); });
  $('#qf-close', sheet).addEventListener('click', () => sheet.remove());
  setTimeout(() => $('#qf-q', sheet).focus(), 80);
}
/* ===== 17) المحتوى: تحديثات / عروض / منتجات / صور / فيديوهات ===== */
const CONTENT_CATEGORIES = [
  { id: 'iftar', label: 'صور الإفطار' },
  { id: 'party', label: 'حفلات' }
];

const CONTENT_KINDS = [
  { id: 'update', label: 'تحديث' },
  { id: 'offer', label: 'عرض' },
  { id: 'product', label: 'منتج' },
  { id: 'photo', label: 'صورة' },
  { id: 'video', label: 'فيديو' }
];

function kindLabel(kind) {
  const found = CONTENT_KINDS.find(k => k.id === kind);
  return found ? found.label : (kind || 'محتوى');
}

function viewContent() {
  const posts = State.posts;
  const notReady = posts === null;
  $('#view').innerHTML = `
    <div class="h1">المحتوى</div>
    <div class="sub" style="margin-bottom:12px">انشر تحديث أو عرض أو منتج أو صورة أو فيديو للمدرسة من الموبايل.</div>
    ${notReady ? `<div class="err">النشر لسه محتاج تفعيل جدول المحتوى على السيرفر. هيتفعّل مع أول تحديث للداتا، وبعدها الشاشة دي تشتغل عادي.</div>` : ''}
    <button class="btn" id="cnt-new" ${notReady ? 'disabled' : ''}>محتوى جديد</button>
    <div class="h2">المنشور</div>
    <div id="cnt-list"></div>`;

  if ($('#cnt-new')) $('#cnt-new').addEventListener('click', openContentSheet);
  const box = $('#cnt-list');
  if (notReady) { box.innerHTML = ''; return; }
  if (!posts || !posts.length) { box.innerHTML = '<div class="sub">لسه مفيش محتوى منشور.</div>'; return; }
  box.innerHTML = posts.map(p => `
    <div class="item" data-post="${esc(p.id)}">
      <div class="av">${esc(kindLabel(p.kind).charAt(0))}</div>
      <div class="mid">
        <div class="nm">${esc(p.title || 'بدون عنوان')}</div>
        <div class="mt">${esc(kindLabel(p.kind))} • ${fmtTime(p.created_at || p.createdAt)}</div>
      </div>
      <span class="tag ${p.published === false ? 'pend' : 'done'}">${p.published === false ? 'مسودة' : 'منشور'}</span>
    </div>`).join('');
  $$('[data-post]').forEach(el => el.addEventListener('click', () => {
    const p = State.posts.find(x => String(x.id) === el.getAttribute('data-post'));
    if (p) openContentSheet(p);
  }));
}

function openContentSheet(post) {
  const isEdit = !!post;
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.innerHTML = `
    <div class="body">
      <div class="grab"></div>
      <div class="h1" style="margin-bottom:10px">${isEdit ? 'تعديل محتوى' : 'محتوى جديد'}</div>
      <div class="chips" id="cs-kinds">
        ${CONTENT_KINDS.map(k => `<span class="chip ${((post && post.kind) || 'update') === k.id ? 'on' : ''}" data-kind="${k.id}">${k.label}</span>`).join('')}
      </div>
      <div class="chips" id="cs-cats">
        ${CONTENT_CATEGORIES.map(c => `<span class="chip ${((post && post.category) || 'iftar') === c.id ? 'on' : ''}" data-cat="${c.id}">${c.label}</span>`).join('')}
      </div>
      <label class="fl">العنوان</label>
      <input id="cs-title" type="text" value="${esc((post && post.title) || '')}" placeholder="مثال: صور إفطار المدرسة" />
      <label class="fl">النص</label>
      <textarea id="cs-body" placeholder="تفاصيل العرض أو التحديث أو وصف الصور">${esc((post && post.body) || '')}</textarea>
      <label class="fl" id="cs-link-label">لينك فيديو (يوتيوب أو فيسبوك) — لو النوع فيديو</label>
      <input id="cs-link" type="text" value="${esc((post && post.link_url) || '')}" placeholder="https://..." />
      <label class="fl">صورة من الموبايل (اختياري)</label>
      <div class="row">
        <button class="btn soft sm" id="cs-img">اختيار صورة</button>
        <button class="btn ghost sm" id="cs-clear-img">مسح الصورة</button>
      </div>
      <div class="hint" id="cs-file">${post && post.media_id ? 'فيه صورة محفوظة بالفعل' : 'مفيش صورة مختارة'}</div>
      <div class="row" style="margin-top:14px">
        <button class="btn" id="cs-save">حفظ ونشر</button>
        <button class="btn ghost" id="cs-close">إلغاء</button>
      </div>
      <div id="cs-msg"></div>
    </div>`;
  document.body.appendChild(sheet);
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.remove(); });
  $('#cs-close', sheet).addEventListener('click', () => sheet.remove());

  let kind = (post && post.kind) || 'update';
  let category = (post && post.category) || 'iftar';
  let mediaB64 = null;
  let mediaMime = null;
  let clearMedia = false;

  $$('[data-kind]', sheet).forEach(chip => chip.addEventListener('click', () => {
    kind = chip.getAttribute('data-kind');
    $$('[data-kind]', sheet).forEach(c => c.classList.toggle('on', c === chip));
    $('#cs-cats', sheet).style.display = kind === 'photo' ? 'flex' : 'none';
    $('#cs-link-label', sheet).style.display = kind === 'video' ? 'block' : 'none';
    $('#cs-link', sheet).style.display = kind === 'video' ? 'block' : 'none';
  }));
  $$('[data-cat]', sheet).forEach(chip => chip.addEventListener('click', () => {
    category = chip.getAttribute('data-cat');
    $$('[data-cat]', sheet).forEach(c => c.classList.toggle('on', c === chip));
  }));
  $('#cs-cats', sheet).style.display = kind === 'photo' ? 'flex' : 'none';
  $('#cs-link-label', sheet).style.display = kind === 'video' ? 'block' : 'none';
  $('#cs-link', sheet).style.display = kind === 'video' ? 'block' : 'none';

  $('#cs-img', sheet).addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('capture', 'environment');
    input.style.display = 'none';
    document.body.appendChild(input);
    input.addEventListener('change', async () => {
      const f = input.files && input.files[0];
      input.remove();
      if (!f) return;
      const blob = await compressImage(f, 1400);
      mediaMime = 'image/jpeg';
      const buf = await blob.arrayBuffer();
      let binary = '';
      const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.length; i += 8192) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
      }
      mediaB64 = btoa(binary);
      clearMedia = false;
      $('#cs-file', sheet).textContent = 'تم اختيار صورة (' + Math.round(blob.size / 1024) + ' كيلو)';
    });
    input.click();
  });

  $('#cs-clear-img', sheet).addEventListener('click', () => {
    mediaB64 = null; mediaMime = null; clearMedia = true;
    $('#cs-file', sheet).textContent = 'الصورة هتتشال عند الحفظ';
  });

  $('#cs-save', sheet).addEventListener('click', async () => {
    const title = $('#cs-title', sheet).value.trim();
    const body = $('#cs-body', sheet).value.trim();
    const link = $('#cs-link', sheet).value.trim();
    if (!title) { $('#cs-msg', sheet).innerHTML = '<div class="err">اكتب عنوان.</div>'; return; }
    const btn = $('#cs-save', sheet);
    btn.disabled = true; btn.textContent = 'بيحفظ…';
    try {
      const data = await rpc('app_admin_content_save', {
        p_token: State.token,
        p_id: isEdit ? post.id : null,
        p_kind: kind,
        p_title: title,
        p_body: body,
        p_category: kind === 'photo' ? category : null,
        p_link_url: link || null,
        p_published: true,
        p_media_b64: mediaB64,
        p_media_mime: mediaMime
      });
      if (!data || (data.status && data.status !== 'ok')) throw new Error((data && data.message) || 'تعذّر الحفظ.');
      sheet.remove();
      await loadPosts();
      viewContent();
      toast('تم الحفظ والنشر');
    } catch (err) {
      const msg = isMissingFunction(err) ? 'النشر لسه مش مفعّل على السيرفر.' : (isNetworkError(err) ? 'مفيش اتصال.' : (err.message || 'خطأ'));
      $('#cs-msg', sheet).innerHTML = `<div class="err">${esc(msg)}</div>`;
      btn.disabled = false; btn.textContent = 'حفظ ونشر';
    }
  });
}

/* ===== 18) الإعدادات ===== */
function viewSettings() {
  const acc = State.account || {};
  $('#view').innerHTML = `
    <div class="h1">الإعدادات</div>

    <div class="card">
      <div style="font-weight:900">حسابك</div>
      <div class="sub" style="margin-top:4px">${esc(acc.name || '')} • ${esc(acc.role || '')}</div>
      <div class="sub">${esc(acc.email || acc.phone || '')}</div>
      <button class="btn ghost sm" id="st-logout" style="margin-top:10px">خروج</button>
    </div>

    <div class="card">
      <div style="font-weight:900;margin-bottom:8px">التسجيل والمقاعد</div>
      <div class="row" style="margin-bottom:10px">
        <input id="st-cap" type="number" min="1" inputmode="numeric" value="${State.stats.capacity || 200}" />
        <button class="btn sm" id="st-save-cap">حفظ المقاعد</button>
      </div>
      <button class="btn ${State.stats.isOpen ? 'bad' : 'ok'}" id="st-toggle">${State.stats.isOpen ? 'إقفال التسجيل' : 'فتح التسجيل'}</button>
      <div class="hint">التغيير بيظهر على موقع المدرسة فورًا.</div>
    </div>

    <div class="card">
      <div style="font-weight:900;margin-bottom:8px">رفع التحضيرات الأوفلاين</div>
      <div class="sub">${State.checkins.filter(c => c.status === 'pending').length} تحضير مستني رفع من ${State.checkins.length}.</div>
      <button class="btn soft sm" id="st-sync" style="margin-top:10px">رفع الآن</button>
    </div>

    <div class="card">
      <div style="font-weight:900;margin-bottom:8px">حسابات الإدارة (${State.accounts.length})</div>
      <div class="scroll-x">
        <table>
          <thead><tr><th>الاسم</th><th>الدور</th><th>الحساب</th></tr></thead>
          <tbody>
            ${State.accounts.filter(a => ADMIN_ROLES.includes(a.role)).map(a => `
              <tr><td>${esc(a.name)}</td><td>${esc(a.role)}</td><td>${esc(a.email || a.phone || a.glcId || '')}</td></tr>`).join('') || '<tr><td colspan="3" class="sub">لسه</td></tr>'}
          </tbody>
        </table>
      </div>
      <div class="hint">إضافة حساب إداري جديد تتم من الموقع (إنشاء حساب) ثم تغيير دوره من هنا.</div>
    </div>

    <div class="card">
      <div style="font-weight:900;margin-bottom:8px">سجل العمليات</div>
      <div id="st-audit" class="sub">جاري التحميل…</div>
    </div>

    <div class="card">
      <div style="font-weight:900">تثبيت الأبلكيشن</div>
      <div class="hint" id="st-install-hint">على آيفون: من Safari اضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية». على أندرويد: استخدم ملف APK أو «تثبيت التطبيق» من القائمة. على ويندوز: من Edge أو Chrome اختر «تثبيت هذا الموقع كتطبيق» أو استخدم مثبّت الويندوز.</div>
      <button class="btn soft sm hidden" id="st-install" style="margin-top:10px">تثبيت التطبيق</button>
    </div>

    <div class="footer-note">إدارة مدرسة الدهانات — نسخة 1.0</div>`;

  $('#st-logout').addEventListener('click', doLogout);

  $('#st-save-cap').addEventListener('click', async () => {
    const val = Number($('#st-cap').value);
    if (!val || val < 1) { toast('اكتب عدد صحيح', 'warn'); return; }
    try {
      const data = await rpc('app_admin_set_capacity', { p_token: State.token, p_capacity: val });
      if (!data || data.status !== 'ok') throw new Error((data && data.message) || 'تعذّر الحفظ');
      State.stats.capacity = Number(data.capacity || val);
      toast('تم تحديث عدد المقاعد');
      viewSettings();
    } catch (err) { toast(isNetworkError(err) ? 'مفيش اتصال' : (err.message || 'خطأ'), 'bad'); }
  });

  $('#st-toggle').addEventListener('click', async () => {
    const next = !State.stats.isOpen;
    try {
      const data = await rpc('app_admin_set_registration', { p_token: State.token, p_open: next });
      if (!data || data.status !== 'ok') throw new Error((data && data.message) || 'تعذّر التغيير');
      State.stats.isOpen = (data.is_open !== undefined) ? !!data.is_open : next;
      toast(State.stats.isOpen ? 'التسجيل اتفتح' : 'التسجيل اتقفل');
      viewSettings();
    } catch (err) { toast(isNetworkError(err) ? 'مفيش اتصال' : (err.message || 'خطأ'), 'bad'); }
  });

  $('#st-sync').addEventListener('click', async () => {
    await syncCheckins();
    toast('تمت المحاولة');
    viewSettings();
  });

  (async () => {
    try {
      const data = await rpc('app_admin_audit', { p_token: State.token, p_limit: 15 });
      const rows = (data && data.rows) || [];
      $('#st-audit').innerHTML = rows.length ? `<div class="scroll-x"><table><tbody>${
        rows.map(r => `<tr><td>${esc(r.action || r.kind || '')}</td><td>${esc(r.detail || r.notes || '')}</td><td>${esc(fmtTime(r.created_at || r.at))}</td></tr>`).join('')
      }</tbody></table></div>` : 'مفيش عمليات مسجلة.';
    } catch (err) {
      $('#st-audit').textContent = isNetworkError(err) ? 'مفيش اتصال.' : 'تعذّر تحميل السجل.';
    }
  })();

  if (deferredInstall) {
    $('#st-install').classList.remove('hidden');
    $('#st-install').addEventListener('click', async () => {
      deferredInstall.prompt();
      deferredInstall = null;
      $('#st-install').classList.add('hidden');
    });
  }
}

/* ===== 19) التشغيل ===== */
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredInstall = e;
  const btn = $('#st-install');
  if (btn) btn.classList.remove('hidden');
});

async function bootApp() {
  renderShell();
  await Promise.all([loadStats(), loadAdminData(), loadCheckins(), loadPosts()]);
  setNetPill();
  renderView();
  syncCheckins();
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* ignore */ });
  }
}

window.addEventListener('online', async () => {
  State.online = true; setNetPill();
  await syncCheckins();
  try { await loadStats(); await loadAdminData(); } catch (e) { /* ignore */ }
  if (State.view === 'home') viewHome();
});
window.addEventListener('offline', () => { State.online = false; setNetPill(); });

async function init() {
  registerServiceWorker();
  try {
    const ok = await restoreSession();
    if (ok) { await bootApp(); return; }
  } catch (e) { /* ignore */ }
  renderLogin();
}

document.addEventListener('DOMContentLoaded', init);
