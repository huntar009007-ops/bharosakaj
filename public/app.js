'use strict';
/* BharosaKaj SPA — vanilla JS, no build step. Bengali default, EN toggle. */
const $ = (s, el) => (el || document).querySelector(s);
const view = $('#view');

let lang = localStorage.getItem('bk_lang') || 'bn';
let token = localStorage.getItem('bk_token') || '';
let adminToken = sessionStorage.getItem('bk_admin_token') || '';
let account = null;
let route = 'home';
let routeParam = null;

const T = {
  tagline: ['বিশ্বস্ত কাজ, হালাল আয়', 'Trusted Work, Honest Income'],
  nav_home: ['হোম', 'Home'], nav_tasks: ['কাজ', 'Tasks'], nav_wallet: ['ওয়ালেট', 'Wallet'],
  nav_history: ['ইতিহাস', 'History'], nav_profile: ['প্রোফাইল', 'Profile'],
  hero_title: ['ভরসা কাজে স্বাগতম', 'Welcome to BharosaKaj'],
  hero_sub: ['ছোট ছোট আসল কাজ করুন, স্ক্রিনশট প্রমাণ দিন, যাচাই হলেই পুরো পেমেন্ট। কোনো জমা লাগে না — একদম ফ্রি।', 'Do small real tasks, submit screenshot proof, get the full pay on approval. No deposit — completely free.'],
  users: ['মোট ব্যবহারকারী', 'Total users'], completed: ['সম্পন্ন কাজ', 'Completed tasks'], paidout: ['মোট পেমেন্ট (৳)', 'Total paid out (৳)'],
  admin: ['অ্যাডমিন / Admin', 'Admin / অ্যাডমিন'],
  post_task: ['+ কাজ পোস্ট করুন', '+ Post a task'],
  login: ['লগইন', 'Log in'], register: ['রেজিস্টার', 'Register'], logout: ['লগআউট', 'Log out'],
  payment_proofs: ['সাম্প্রতিক পেমেন্ট প্রমাণ', 'Recent payment proofs'],
  latest_tasks: ['সাম্প্রতিক কাজ', 'Latest tasks'],
  no_tasks: ['এখনো কোনো কাজ নেই। প্রথম কাজটি পোস্ট করুন!', 'No tasks yet. Post the first one!'],
  balance: ['ব্যালেন্স', 'Balance'], earned: ['মোট আয়', 'Total earned'],
  withdraw: ['টাকা তুলুন', 'Withdraw'], min_withdraw: ['সর্বনিম্ন উত্তোলন ৳১০০ (বিকাশ/নগদ)', 'Minimum withdrawal ৳100 (bKash/Nagad)'],
  accept: ['কাজটি নিন', 'Accept task'], submit_proof: ['প্রমাণ জমা দিন', 'Submit proof'],
  work_link: ['কাজের লিংক খুলুন', 'Open work link'],
  slots: ['স্লট', 'slots'], per_task: ['প্রতি কাজ', 'per task'],
  state_accepted: ['গৃহীত', 'Accepted'], state_pending: ['যাচাই চলছে', 'Under review'],
  state_approved: ['অনুমোদিত ও পেমেন্ট হয়েছে', 'Approved & paid'], state_rejected: ['বাতিল', 'Rejected'],
  my_work: ['আমার নেওয়া কাজ', 'My accepted work'], my_tasks: ['আমার পোস্ট করা কাজ', 'My posted tasks'],
  need_login: ['আগে লগইন করুন', 'Please log in first'],
  save: ['সেভ করুন', 'Save'],
};
const t = (k) => (T[k] ? T[k][lang === 'bn' ? 0 : 1] : k);
const money = (p) => '৳' + (p / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (adminToken) headers['x-admin-token'] = adminToken;
  const res = await fetch('/api' + path, { ...opts, headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    const e = (data && data.error) || {};
    throw new Error(lang === 'bn' ? (e.bn || 'সমস্যা হয়েছে') : (e.en || 'Something went wrong'));
  }
  return data;
}
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2800);
}
function go(r, param) { route = r; routeParam = param || null; render(); window.scrollTo(0, 0); }

const TYPE_GRADIENTS = [
  ['#f43f5e', '#fb923c'], ['#2563eb', '#06b6d4'], ['#7c3aed', '#db2777'], ['#059669', '#84cc16'],
  ['#e2603c', '#d1495b'], ['#0ea5e9', '#6366f1'], ['#eab308', '#f97316'], ['#14b8a6', '#0b5d3b'],
];
function typeStyle(name) {
  let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) % 997;
  const g = TYPE_GRADIENTS[h % TYPE_GRADIENTS.length];
  return `background:linear-gradient(140deg,${g[0]},${g[1]})`;
}
function statePill(state) {
  return `<span class="state ${state}">${t('state_' + state)}</span>`;
}
function taskCard(task, opts = {}) {
  return `<div class="task">
    <div class="task-head">
      <div class="type-tile" style="${typeStyle(task.type)}">🧩</div>
      <div><h3>${esc(task.type)}</h3><div class="poster">${esc(task.posterName || '')}</div></div>
    </div>
    <div class="desc">${esc(task.description)}</div>
    <div class="meta">
      <span class="pill pay">${money(task.payPaisa)} ${t('per_task')}</span>
      <span class="pill">${task.slotsTaken}/${task.slots} ${t('slots')}</span>
      <span class="pill">🖼️ ${task.requiredScreenshots}</span>
      <span class="pill">⏱️ ${task.timeLimitHours}h</span>
    </div>
    <div class="actions">
      <a class="btn small ghost" href="${esc(task.workLink)}" target="_blank" rel="noopener">${t('work_link')}</a>
      ${opts.accept ? `<button class="btn small" data-accept="${task.id}">${t('accept')}</button>` : ''}
    </div>
  </div>`;
}

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  $('#langToggle').textContent = lang === 'bn' ? 'EN' : 'বাংলা';
  document.querySelectorAll('#bottomnav button').forEach((b) => b.classList.toggle('active', b.dataset.nav === route));
}
$('#langToggle').addEventListener('click', () => {
  lang = lang === 'bn' ? 'en' : 'bn';
  localStorage.setItem('bk_lang', lang);
  render();
});
document.querySelectorAll('#bottomnav button').forEach((b) =>
  b.addEventListener('click', () => go(b.dataset.nav)));

/* Hidden owner access: no visible admin button anywhere. The owner opens the
   admin PIN screen by tapping the logo/name 5 times quickly, or by opening
   the site with #admin at the end of the address. The PIN is still required
   and enforced by the server for every admin action. */
let brandTaps = [];
const brandEl = $('#brandTap');
if (brandEl) brandEl.addEventListener('click', () => {
  const now = Date.now();
  brandTaps = brandTaps.filter((ts) => now - ts < 2500);
  brandTaps.push(now);
  if (brandTaps.length >= 5) { brandTaps = []; go(adminToken ? 'admin' : 'adminLogin'); }
});
if (location.hash === '#admin') route = 'adminLogin';

async function render() {
  applyI18n();
  try {
    if (route === 'home') return renderHome();
    if (route === 'tasks') return renderTasks();
    if (route === 'auth') return renderAuth();
    if (route === 'post') return renderPost();
    if (route === 'wallet') return renderWallet();
    if (route === 'history') return renderHistory();
    if (route === 'profile') return renderProfile();
    if (route === 'admin') return renderAdmin();
    if (route === 'adminLogin') return renderAdminLogin();
  } catch (e) { toast(e.message); }
}

/* ------------------------------------------------------------------ HOME */
async function renderHome() {
  const s = await api('/stats');
  const tasksData = await api('/tasks').catch(() => ({ tasks: [] }));
  view.innerHTML = `
    <section class="hero">
      <div class="coin c1">৳</div><div class="coin c2">৳</div>
      <h1>${t('hero_title')}</h1><p>${t('hero_sub')}</p>
      <div class="hero-actions">
        <button class="btn" id="hPost">${t('post_task')}</button>
      </div>
    </section>
    <div class="stat-grid">
      <div class="stat s1"><b>${s.users}</b><span>${t('users')}</span></div>
      <div class="stat s2"><b>${s.completedTasks}</b><span>${t('completed')}</span></div>
      <div class="stat s3"><b>${money(s.totalPaidPaisa)}</b><span>${t('paidout')}</span></div>
    </div>
    <div class="card"><h3 style="margin-top:0">${t('payment_proofs')}</h3>
      ${s.feed.length ? s.feed.map(f => `<div class="feed-item"><span>${esc(f.firstName)} · ${esc(f.district)}</span><b>${money(f.amountPaisa)}</b><span class="muted">${esc(f.method)}</span></div>`).join('') : `<div class="empty">—</div>`}
    </div>
    <h2 class="sec">${t('latest_tasks')}</h2>
    ${tasksData.tasks.length ? tasksData.tasks.slice(0, 10).map(x => taskCard(x, { accept: true })).join('') : `<div class="empty">${t('no_tasks')}</div>`}`;
  $('#hPost').onclick = () => (account ? go('post') : go('auth'));
  bindAcceptButtons();
}

/* ----------------------------------------------------------------- TASKS */
async function renderTasks() {
  const data = await api('/tasks');
  view.innerHTML = `<h2 class="sec">${t('nav_tasks')}</h2>
    <input id="taskSearch" placeholder="🔍 YouTube / TikTok / Website…" style="width:100%;padding:11px;border:1.5px solid var(--border);border-radius:12px;margin-bottom:12px">
    <div id="taskList">${data.tasks.length ? data.tasks.map(x => taskCard(x, { accept: true })).join('') : `<div class="empty">${t('no_tasks')}</div>`}</div>`;
  $('#taskSearch').addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase();
    $('#taskList').innerHTML = data.tasks
      .filter(x => (x.type + ' ' + x.description).toLowerCase().includes(q))
      .map(x => taskCard(x, { accept: true })).join('') || `<div class="empty">${t('no_tasks')}</div>`;
    bindAcceptButtons();
  });
  bindAcceptButtons();
}
function bindAcceptButtons() {
  view.querySelectorAll('[data-accept]').forEach((b) => (b.onclick = async () => {
    if (!account) return go('auth');
    try {
      await api(`/tasks/${b.dataset.accept}/accept`, { method: 'POST', body: {} });
      toast(lang === 'bn' ? 'কাজটি নেওয়া হয়েছে — সময় শুরু!' : 'Task accepted — the clock has started!');
      go('profile');
    } catch (e) { toast(e.message); }
  }));
}

/* ------------------------------------------------------------------ AUTH */
function renderAuth() {
  view.innerHTML = `
  <div class="card" style="margin-top:10px">
    <div class="row" style="gap:8px;margin-bottom:14px">
      <button class="btn block" id="tabLogin">${t('login')}</button>
      <button class="btn ghost block" id="tabRegister">${t('register')}</button>
    </div>
    <form id="loginForm">
      <div class="field"><label>${lang === 'bn' ? 'মোবাইল নম্বর' : 'Mobile number'}</label><input name="mobile" inputmode="numeric" required placeholder="01XXXXXXXXX"></div>
      <div class="field"><label>${lang === 'bn' ? 'পাসওয়ার্ড' : 'Password'}</label><input name="password" type="password" required></div>
      <button class="btn block" type="submit">${t('login')}</button>
    </form>
    <form id="registerForm" style="display:none">
      <div class="field"><label>${lang === 'bn' ? 'নাম' : 'Name'}</label><input name="name" required></div>
      <div class="field"><label>${lang === 'bn' ? 'মোবাইল নম্বর' : 'Mobile number'}</label><input name="mobile" inputmode="numeric" required placeholder="01XXXXXXXXX"></div>
      <div class="field"><label>${lang === 'bn' ? 'পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)' : 'Password (min 6 characters)'}</label><input name="password" type="password" required minlength="6"></div>
      <div class="field"><label>${lang === 'bn' ? 'জেলা' : 'District'}</label><input name="district"></div>
      <div class="field"><label>${lang === 'bn' ? 'পেমেন্ট মাধ্যম' : 'Payment method'}</label>
        <select name="paymentMethod"><option value="">—</option><option>bKash</option><option>Nagad</option></select></div>
      <div class="field"><label>${lang === 'bn' ? 'বিকাশ/নগদ নম্বর' : 'bKash/Nagad number'}</label><input name="paymentNumber" inputmode="numeric"></div>
      <div class="field"><label>${lang === 'bn' ? 'রেফারেল কোড (থাকলে)' : 'Referral code (if any)'}</label><input name="referralCode" placeholder="BK0000"></div>
      <button class="btn gold block" type="submit">${t('register')}</button>
    </form>
  </div>`;
  const lf = $('#loginForm'), rf = $('#registerForm');
  $('#tabLogin').onclick = () => { lf.style.display = ''; rf.style.display = 'none'; };
  $('#tabRegister').onclick = () => { lf.style.display = 'none'; rf.style.display = ''; };
  lf.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const d = await api('/login', { method: 'POST', body: Object.fromEntries(new FormData(lf)) });
      token = d.token; account = d.account; localStorage.setItem('bk_token', token);
      toast(lang === 'bn' ? 'লগইন হয়েছে' : 'Logged in'); go('home');
    } catch (err) { toast(err.message); }
  };
  rf.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const d = await api('/register', { method: 'POST', body: Object.fromEntries(new FormData(rf)) });
      token = d.token; account = d.account; localStorage.setItem('bk_token', token);
      toast(lang === 'bn' ? 'অ্যাকাউন্ট তৈরি হয়েছে' : 'Account created'); go('home');
    } catch (err) { toast(err.message); }
  };
}

/* ------------------------------------------------------------- POST TASK */
const TYPE_CHIPS = ['YouTube', 'Facebook', 'TikTok', 'Instagram', 'X (Twitter)', 'LinkedIn', 'Telegram', 'Website', 'Browser', 'Google', 'Online Shop', 'Other'];
function renderPost() {
  if (!account) return go('auth');
  view.innerHTML = `
  <div class="card" style="margin-top:10px">
    <h3 style="margin-top:0">${t('post_task')}</h3>
    <div class="hint" style="margin-bottom:10px">${lang === 'bn' ? 'জবদাতা' : 'Poster'}: <b>${esc(account.name)}</b></div>
    <form id="postForm">
      <div class="field"><label>${lang === 'bn' ? 'কাজের ধরণ / প্ল্যাটফর্মের নাম টাইপ করুন' : 'Type the task type / platform name'}</label>
        <input name="type" id="typeInput" required placeholder="YouTube, Website, TikTok…">
        <div class="chips">${TYPE_CHIPS.map(c => `<button type="button" class="chip" data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      </div>
      <div class="field"><label>${lang === 'bn' ? 'কি কাজ' : 'What is the work'}</label>
        <textarea name="description" rows="3" required></textarea></div>
      <div class="field"><label>${lang === 'bn' ? 'কাজের লিংক (এই লিংকে ঢুকে কাজটি করুন)' : 'Work link (open this link and do the work)'}</label>
        <input name="workLink" required placeholder="https://…">
        <div class="hint">${lang === 'bn' ? 'কাজের লিংক শুধুমাত্র কাজের উপকরণের জন্য — ফলো/সাবস্ক্রাইব কেনার কাজ পোস্ট করা যাবে না।' : 'Work links are for work material only — no buying follows/subscribes.'}</div>
      </div>
      <div class="field"><label>${lang === 'bn' ? 'পারিশ্রমিক (প্রতি কাজ, ৳)' : 'Pay per task (৳)'}</label>
        <input name="pay" id="payInput" type="number" step="0.01" min="0.5" required placeholder="0.50">
        <div class="chips">${[0.5, 1, 2, 5, 10].map(v => `<button type="button" class="chip money" data-money="${v}">৳${v}</button>`).join('')}</div>
      </div>
      <div class="row">
        <div class="field" style="flex:1"><label>${lang === 'bn' ? 'স্লট' : 'Slots'}</label><input name="slots" type="number" min="1" value="10" required></div>
        <div class="field" style="flex:1"><label>${lang === 'bn' ? 'কয়টি স্ক্রিনশট লাগবে (১–৫)' : 'Screenshots required (1–5)'}</label>
          <select name="requiredScreenshots">${[1, 2, 3, 4, 5].map(n => `<option>${n}</option>`).join('')}</select></div>
        <div class="field" style="flex:1"><label>${lang === 'bn' ? 'সময়সীমা' : 'Time limit'}</label>
          <select name="timeLimitHours"><option value="1">1h</option><option value="3" selected>3h</option></select></div>
      </div>
      <div id="fundInfo" class="hint" style="margin-bottom:10px"></div>
      <button class="btn gold block" type="submit">${t('post_task')}</button>
    </form>
  </div>`;
  view.querySelectorAll('[data-chip]').forEach((c) => (c.onclick = () => { $('#typeInput').value = c.dataset.chip === 'Other' ? '' : c.dataset.chip; $('#typeInput').focus(); }));
  view.querySelectorAll('[data-money]').forEach((c) => (c.onclick = () => { $('#payInput').value = c.dataset.money; updateFund(); }));
  const updateFund = () => {
    const f = $('#postForm'); const pay = parseFloat(f.pay.value) || 0; const slots = parseInt(f.slots.value) || 0;
    const fee = Math.round(pay * slots * 0.10 * 100) / 100;
    $('#fundInfo').textContent = pay && slots
      ? (lang === 'bn' ? `মোট ফান্ড: ৳${(pay * slots).toFixed(2)} + ১০% সার্ভিস ফি ৳${fee.toFixed(2)} = ৳${(pay * slots + fee).toFixed(2)} (অ্যাডমিন নিশ্চিত করলে কাজ লাইভ হবে)`
                        : `Total funding: ৳${(pay * slots).toFixed(2)} + 10% fee ৳${fee.toFixed(2)} = ৳${(pay * slots + fee).toFixed(2)} (goes live when admin confirms funding)`)
      : '';
  };
  $('#postForm').addEventListener('input', updateFund);
  $('#postForm').onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    try {
      const d = await api('/tasks', { method: 'POST', body: fd });
      toast(lang === 'bn' ? `কাজ পোস্ট হয়েছে! মোট ফান্ড ${money(d.fundingTotalPaisa)} — অ্যাডমিন নিশ্চিত করলে লাইভ হবে` : `Task posted! Funding total ${money(d.fundingTotalPaisa)} — goes live on admin confirmation`);
      go('profile');
    } catch (err) { toast(err.message); }
  };
}

/* ---------------------------------------------------------------- WALLET */
async function renderWallet() {
  if (!account) return go('auth');
  const w = await api('/wallet');
  account.balancePaisa = w.balancePaisa; account.earnedPaisa = w.earnedPaisa;
  view.innerHTML = `
    <div class="stat-grid" style="grid-template-columns:1fr 1fr">
      <div class="stat s1"><b>${money(w.balancePaisa)}</b><span>${t('balance')}</span></div>
      <div class="stat s2"><b>${money(w.earnedPaisa)}</b><span>${t('earned')}</span></div>
    </div>
    ${w.bonusLockedPaisa ? `<div class="card row between"><span>🔒 ${lang === 'bn' ? 'লকড রেফারেল বোনাস' : 'Locked referral bonus'}</span><b>${money(w.bonusLockedPaisa)}</b><button class="btn small" id="bonusHow" type="button">${lang === 'bn' ? 'কীভাবে তুলবো?' : 'How to unlock?'}</button></div>` : ''}
    <div class="card">
      <h3 style="margin-top:0">${t('withdraw')}</h3>
      <div class="hint">${t('min_withdraw')}</div>
      <form id="wdForm" style="margin-top:10px">
        <div class="field"><label>৳</label><input name="amount" type="number" step="0.01" min="100" required></div>
        <div class="field"><label>${lang === 'bn' ? 'মাধ্যম' : 'Method'}</label>
          <select name="method"><option>bKash</option><option>Nagad</option></select></div>
        <div class="field"><label>${lang === 'bn' ? 'নম্বর' : 'Number'}</label><input name="number" value="${esc(account.paymentNumber || '')}" required></div>
        <button class="btn gold block" type="submit">${t('withdraw')}</button>
      </form>
    </div>
    <h2 class="sec">${lang === 'bn' ? 'উত্তোলনের তালিকা' : 'Withdrawals'}</h2>
    ${w.withdrawals.length ? w.withdrawals.map(x => `<div class="card row between"><span>${money(x.amountPaisa)} · ${esc(x.method)}</span><span class="state ${x.status === 'paid' ? 'approved' : x.status === 'rejected' ? 'rejected' : 'pending'}">${x.status}</span></div>`).join('') : '<div class="empty">—</div>'}`;
  $('#wdForm').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/withdrawals', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast(lang === 'bn' ? 'অনুরোধ পাঠানো হয়েছে' : 'Request sent'); render(); }
    catch (err) { toast(err.message); }
  };
  const bh = $('#bonusHow');
  if (bh) bh.onclick = () => alert(lang === 'bn' ? 'এই বোনাসটা তখনই খুলবে, যখন আপনার রেফার করা বন্ধু কাজ করে মোট ৳৫০০ আয় করবে। তারপর টাকাটা সরাসরি আপনার ব্যালেন্সে চলে আসবে — তখন তুলতে পারবেন।' : 'This bonus unlocks when your referred friend has earned ৳500 in total from approved work. It then moves straight into your balance, ready to withdraw.');
}

/* --------------------------------------------------------------- HISTORY */
async function renderHistory() {
  if (!account) return go('auth');
  const h = await api('/history');
  const labels = { task_earning: ['কাজের আয়', 'Task earning'], referral_bonus: ['রেফারেল বোনাস', 'Referral bonus'], referral_bonus_locked: ['রেফারেল বোনাস (লকড)', 'Referral bonus (locked)'], referral_bonus_unlocked: ['রেফারেল বোনাস (আনলক)', 'Referral bonus (unlocked)'], withdrawal_hold: ['উত্তোলন (অপেক্ষমাণ)', 'Withdrawal (pending)'], withdrawal_paid: ['উত্তোলন পেমেন্ট হয়েছে', 'Withdrawal paid'], withdrawal_refund: ['উত্তোলন ফেরত', 'Withdrawal refund'] };
  view.innerHTML = `<h2 class="sec">${t('nav_history')}</h2>` +
    (h.history.length ? h.history.map(x => `<div class="card row between"><span>${esc((labels[x.kind] || [x.kind, x.kind])[lang === 'bn' ? 0 : 1])}${x.note ? ' · ' + esc(x.note) : ''}<br><span class="small muted">${new Date(x.at).toLocaleString()}</span></span><b>${x.amountPaisa > 0 ? '+' : ''}${money(x.amountPaisa)}</b></div>`).join('') : '<div class="empty">—</div>');
}

/* --------------------------------------------------------------- PROFILE */
async function renderProfile() {
  if (!account) return go('auth');
  const [work, mine, rating] = await Promise.all([api('/my/work'), api('/my/tasks'), api('/my/rating')]);
  view.innerHTML = `
    <div class="card" style="margin-top:10px">
      <div class="row between"><h3 style="margin:0">${esc(account.name)}</h3><span class="pill">⭐ ${rating.count ? rating.average.toFixed(1) : '—'} (${rating.count})</span></div>
      <div class="small muted">${esc(account.mobile)} · ${esc(account.district || '')}</div>
      <div class="row" style="margin-top:8px"><span class="pill pay">${t('balance')}: ${money(account.balancePaisa)}</span>
      <span class="pill">${lang === 'bn' ? 'রেফারেল কোড' : 'Referral code'}: <b>${esc(account.referralCode)}</b></span></div>
      <form id="profForm" style="margin-top:12px">
        <div class="field"><label>${lang === 'bn' ? 'নাম' : 'Name'}</label><input name="name" value="${esc(account.name)}"></div>
        <div class="field"><label>${lang === 'bn' ? 'জেলা' : 'District'}</label><input name="district" value="${esc(account.district || '')}"></div>
        <div class="row">
          <div class="field" style="flex:1"><label>${lang === 'bn' ? 'মাধ্যম' : 'Method'}</label>
            <select name="paymentMethod"><option value="">—</option><option ${account.paymentMethod === 'bKash' ? 'selected' : ''}>bKash</option><option ${account.paymentMethod === 'Nagad' ? 'selected' : ''}>Nagad</option></select></div>
          <div class="field" style="flex:2"><label>${lang === 'bn' ? 'বিকাশ/নগদ নম্বর' : 'bKash/Nagad number'}</label><input name="paymentNumber" value="${esc(account.paymentNumber || '')}"></div>
        </div>
        <button class="btn block" type="submit">${t('save')}</button>
      </form>
      <button class="btn ghost block" id="logoutBtn" style="margin-top:10px">${t('logout')}</button>
    </div>
    <h2 class="sec">${t('my_work')}</h2>
    ${work.work.length ? work.work.map(w => `
      <div class="card">
        <div class="row between"><b>${esc(w.task ? w.task.type : '')}</b>${statePill(w.state)}</div>
        <div class="small muted">${esc(w.task ? w.task.description : '')}</div>
        <div class="small">⏱️ ${new Date(w.deadlineAt).toLocaleString()} · ${money(w.task ? w.task.payPaisa : 0)}</div>
        ${w.state === 'accepted' ? `
          <div class="field" style="margin-top:10px"><label>🖼️ ${w.task.requiredScreenshots} ${lang === 'bn' ? 'টি স্ক্রিনশট' : 'screenshots'} (<span id="cnt-${w.id}">0/${w.task.requiredScreenshots}</span>)</label>
          <input type="file" accept="image/*" multiple id="files-${w.id}"></div>
          <button class="btn block" data-proof="${w.id}" data-need="${w.task.requiredScreenshots}">${t('submit_proof')}</button>` : ''}
        ${w.state === 'approved' ? `<div class="row" style="margin-top:8px"><select id="stars-${w.id}"><option>5</option><option>4</option><option>3</option><option>2</option><option>1</option></select><button class="btn small ghost" data-rate="${w.id}">⭐ ${lang === 'bn' ? 'ক্লায়েন্টকে রেটিং দিন' : 'Rate client'}</button>
          <button class="btn small ghost" data-dispute="${w.id}">⚠️ ${lang === 'bn' ? 'রিপোর্ট' : 'Report'}</button></div>` : ''}
      </div>`).join('') : '<div class="empty">—</div>'}
    <h2 class="sec">${t('my_tasks')}</h2>
    ${mine.tasks.length ? mine.tasks.map(x => `<div class="card row between"><span><b>${esc(x.type)}</b> · ${money(x.payPaisa)} × ${x.slots}<br><span class="small muted">${x.funded ? (lang === 'bn' ? 'ফান্ড নিশ্চিত ✓' : 'Funded ✓') : (lang === 'bn' ? 'ফান্ডের অপেক্ষায়' : 'Awaiting funding')} · ${esc(x.status)}</span></span></div>`).join('') : '<div class="empty">—</div>'}`;
  $('#profForm').onsubmit = async (e) => {
    e.preventDefault();
    try { const d = await api('/profile', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); account = d.account; toast(t('save')); }
    catch (err) { toast(err.message); }
  };
  $('#logoutBtn').onclick = async () => { await api('/logout', { method: 'POST', body: {} }).catch(() => {}); token = ''; account = null; localStorage.removeItem('bk_token'); go('home'); };
  view.querySelectorAll('input[type=file]').forEach((inp) => inp.addEventListener('change', () => {
    const id = inp.id.replace('files-', '');
    const sub = work.work.find(w => w.id === id);
    const cnt = $('#cnt-' + id); if (cnt && sub) cnt.textContent = `${inp.files.length}/${sub.task.requiredScreenshots}`;
  }));
  view.querySelectorAll('[data-proof]').forEach((b) => (b.onclick = async () => {
    const inp = $('#files-' + b.dataset.proof);
    const need = parseInt(b.dataset.need, 10);
    if (!inp.files.length || inp.files.length !== need) return toast(lang === 'bn' ? `ঠিক ${need}টি স্ক্রিনশট দিন` : `Select exactly ${need} screenshots`);
    const images = [];
    for (const f of inp.files) images.push(await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); }));
    try { await api(`/submissions/${b.dataset.proof}/proof`, { method: 'POST', body: { images } }); toast(lang === 'bn' ? 'প্রমাণ জমা হয়েছে' : 'Proof submitted'); render(); }
    catch (err) { toast(err.message); }
  }));
  view.querySelectorAll('[data-rate]').forEach((b) => (b.onclick = async () => {
    try { await api(`/submissions/${b.dataset.rate}/rate`, { method: 'POST', body: { stars: $('#stars-' + b.dataset.rate).value } }); toast('⭐'); }
    catch (err) { toast(err.message); }
  }));
  view.querySelectorAll('[data-dispute]').forEach((b) => (b.onclick = async () => {
    const reason = prompt(lang === 'bn' ? 'সমস্যাটি লিখুন' : 'Describe the problem');
    if (!reason) return;
    try { await api('/disputes', { method: 'POST', body: { submissionId: b.dataset.dispute, reason } }); toast(lang === 'bn' ? 'রিপোর্ট পাঠানো হয়েছে' : 'Report sent'); }
    catch (err) { toast(err.message); }
  }));
}

/* ----------------------------------------------------------------- ADMIN */
function renderAdminLogin() {
  view.innerHTML = `<div class="card" style="margin-top:10px">
    <h3 style="margin-top:0">🛡️ ${t('admin')}</h3>
    <form id="pinForm">
      <div class="field"><label>${lang === 'bn' ? 'অ্যাডমিন PIN দিন' : 'Enter admin PIN'}</label>
      <input name="pin" type="password" inputmode="numeric" required></div>
      <button class="btn block" type="submit">${lang === 'bn' ? 'খুলুন' : 'Unlock'}</button>
    </form></div>`;
  $('#pinForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const d = await api('/admin/login', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      adminToken = d.adminToken; sessionStorage.setItem('bk_admin_token', adminToken); go('admin');
    } catch (err) { toast(err.message); }
  };
}

async function renderAdmin() {
  let d;
  try { d = await api('/admin/dashboard'); }
  catch (e) { adminToken = ''; sessionStorage.removeItem('bk_admin_token'); return go('adminLogin'); }
  view.innerHTML = `
    <h2 class="sec">🛡️ ${t('admin')}</h2>
    <div class="stat-grid" style="grid-template-columns:1fr 1fr">
      <div class="stat s1"><b>${money(d.commission.totalNetPaisa)}</b><span>${lang === 'bn' ? 'মোট কমিশন (রেফারেল বাদে)' : 'Total commission (net)'}</span></div>
      <div class="stat s2"><b>${money(d.commission.monthNetPaisa)}</b><span>${lang === 'bn' ? 'এই মাসের কমিশন' : 'This month'}</span></div>
    </div>
    <div class="card"><h3 style="margin-top:0">${lang === 'bn' ? 'PIN পরিবর্তন' : 'Change PIN'}</h3>
      <form id="pinChange" class="row">
        <input name="currentPin" type="password" placeholder="${lang === 'bn' ? 'বর্তমান PIN' : 'Current PIN'}" style="flex:1;padding:10px;border:1.5px solid var(--border);border-radius:10px">
        <input name="newPin" type="password" placeholder="${lang === 'bn' ? 'নতুন PIN' : 'New PIN'}" style="flex:1;padding:10px;border:1.5px solid var(--border);border-radius:10px">
        <button class="btn small" type="submit">${t('save')}</button>
      </form></div>
    <h2 class="sec">${lang === 'bn' ? 'যাচাইয়ের অপেক্ষায়' : 'Pending reviews'} (${d.pendingSubmissions.length})</h2>
    ${d.pendingSubmissions.map(s => `<div class="card">
      <b>${esc(s.task ? s.task.type : '')}</b> · ${esc(s.workerName)} · ${money(s.task ? s.task.payPaisa : 0)}
      <div class="proof-grid">${s.proofImages.map(i => `<img src="${i}" alt="proof">`).join('')}</div>
      <div class="row" style="margin-top:10px">
        <button class="btn small" data-approve="${s.id}">✓ ${lang === 'bn' ? 'অনুমোদন' : 'Approve'}</button>
        <button class="btn small danger" data-reject="${s.id}">✗ ${lang === 'bn' ? 'বাতিল' : 'Reject'}</button>
      </div></div>`).join('') || '<div class="empty">—</div>'}
    <h2 class="sec">${lang === 'bn' ? 'উত্তোলনের অপেক্ষায়' : 'Pending withdrawals'} (${d.pendingWithdrawals.length})</h2>
    ${d.pendingWithdrawals.map(w => `<div class="card row between"><span>${esc(w.accountName)} · ${money(w.amountPaisa)} · ${esc(w.method)} ${esc(w.number)}</span>
      <span class="row"><button class="btn small" data-wdpaid="${w.id}">✓ Paid</button><button class="btn small danger" data-wdrej="${w.id}">✗</button></span></div>`).join('') || '<div class="empty">—</div>'}
    <h2 class="sec">${lang === 'bn' ? 'বিরোধ' : 'Disputes'} (${d.disputes.length})</h2>
    ${d.disputes.map(x => `<div class="card"><div>${esc(x.reason)}</div>
      <div class="row" style="margin-top:8px"><input id="dec-${x.id}" placeholder="${lang === 'bn' ? 'সিদ্ধান্ত লিখুন' : 'Write decision'}" style="flex:1;padding:9px;border:1.5px solid var(--border);border-radius:10px">
      <button class="btn small" data-resolve="${x.id}">${lang === 'bn' ? 'মীমাংসা' : 'Resolve'}</button></div></div>`).join('') || '<div class="empty">—</div>'}
    <h2 class="sec">${lang === 'bn' ? 'সব কাজ' : 'All tasks'}</h2>
    ${d.tasks.map(x => `<div class="card row between"><span><b>${esc(x.type)}</b> · ${esc(x.posterName)} · ${money(x.payPaisa)} × ${x.slots}<br>
      <span class="small muted">${x.funded ? 'Funded ✓ ' + money(x.fundingTotalPaisa) : (lang === 'bn' ? 'ফান্ড হয়নি' : 'Not funded')} · ${esc(x.status)}</span></span>
      <span class="row">${x.funded ? '' : `<button class="btn small gold" data-fund="${x.id}">💰 Fund</button>`}
      <button class="btn small ghost" data-tstatus="${x.id}" data-cur="${x.status}">${x.status === 'paused' ? '▶' : '⏸'}</button>
      <button class="btn small danger" data-tdel="${x.id}">🗑</button></span></div>`).join('')}
    <h2 class="sec">${lang === 'bn' ? 'কমিশন ইতিহাস' : 'Commission history'}</h2>
    ${d.commission.history.map(h => `<div class="feed-item"><span>${new Date(h.at).toLocaleDateString()}</span><span>${lang === 'bn' ? 'কমিশন' : 'Commission'} ${money(h.commissionPaisa)}${h.referralPaisa ? ' · ' + (lang === 'bn' ? 'রেফারেল' : 'Referral') + ' ' + money(h.referralPaisa) : ''}</span></div>`).join('') || '<div class="empty">—</div>'}`;
  const act = (sel, fn) => view.querySelectorAll(sel).forEach((b) => (b.onclick = async () => { try { await fn(b); render(); } catch (e) { toast(e.message); } }));
  act('[data-approve]', (b) => api(`/admin/submissions/${b.dataset.approve}/approve`, { method: 'POST', body: {} }));
  act('[data-reject]', (b) => api(`/admin/submissions/${b.dataset.reject}/reject`, { method: 'POST', body: {} }));
  act('[data-wdpaid]', (b) => api(`/admin/withdrawals/${b.dataset.wdpaid}/paid`, { method: 'POST', body: {} }));
  act('[data-wdrej]', (b) => api(`/admin/withdrawals/${b.dataset.wdrej}/reject`, { method: 'POST', body: {} }));
  act('[data-fund]', (b) => api(`/admin/tasks/${b.dataset.fund}/fund`, { method: 'POST', body: {} }));
  act('[data-tdel]', (b) => api(`/admin/tasks/${b.dataset.tdel}/delete`, { method: 'POST', body: {} }));
  act('[data-tstatus]', (b) => api(`/admin/tasks/${b.dataset.tstatus}/status`, { method: 'POST', body: { status: b.dataset.cur === 'paused' ? 'active' : 'paused' } }));
  act('[data-resolve]', (b) => api(`/admin/disputes/${b.dataset.resolve}/resolve`, { method: 'POST', body: { decision: $('#dec-' + b.dataset.resolve).value } }));
  $('#pinChange').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/admin/change-pin', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast(lang === 'bn' ? 'PIN বদল হয়েছে' : 'PIN changed'); e.target.reset(); }
    catch (err) { toast(err.message); }
  };
}

/* ------------------------------------------------------------------ boot */
(async () => {
  if (token) {
    try { const d = await api('/me'); account = d.account; if (!account) { token = ''; localStorage.removeItem('bk_token'); } }
    catch { token = ''; localStorage.removeItem('bk_token'); }
  }
  render();
})();
