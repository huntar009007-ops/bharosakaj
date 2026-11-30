'use strict';
/**
 * BharosaKaj / ভরসা কাজ — client-funded microtask marketplace.
 * বিশ্বস্ত কাজ, হালাল আয় / Trusted Work, Honest Income.
 *
 * Business rules baked in here:
 * - Money is integer paisa everywhere; display formatting happens client-side.
 * - Minimum task pay ৳0.50 (50 paisa). Minimum withdrawal ৳100 (10000 paisa).
 * - Client funds pay x slots + 10% service fee on top. Worker always gets
 *   the FULL shown pay on approval. Owner commission = 10% of task value,
 *   earned only on approved completions. Referrer earns 20% of the
 *   commission (= 2% of task value), paid from the commission, single level,
 *   only on approval — never on signup, never on deposits.
 * - NO worker deposits / activation fees / investment packages exist in
 *   this codebase, by design. Cash movement is manual & off-platform:
 *   the app records client funding as declared and admin-confirmed.
 */
const path = require('path');
const express = require('express');
const db = require('./db');
const sec = require('./security');

const MIN_PAY_PAISA = 50;          // ৳0.50
const MIN_WITHDRAW_PAISA = 10000;  // ৳100
const COMMISSION_PCT = 10;         // owner commission on approved work
const REFERRAL_OF_COMMISSION = 20; // referrer gets 20% of the commission
const REF_BONUS_PAISA = 1000;          // ৳10 locked referral bonus per referred user
const REF_BONUS_UNLOCK_EARN_PAISA = 50000; // unlocks when the referred user has earned ৳500
const SESSION_TTL = 30 * 24 * 3600 * 1000;
const ADMIN_TTL = 12 * 3600 * 1000;
const MAX_PROOF_IMAGE_CHARS = 2_000_000; // ~1.5 MB base64 per screenshot

const app = express();
app.use(express.json({ limit: '30mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  next();
});
/* Brute-force guard for user logins: max 10 failed tries per IP per 15 min. */
const loginFails = new Map();
function loginBlocked(req) {
  const rec = loginFails.get(req.ip);
  return rec && rec.until > now();
}
function loginFailed(req) {
  const rec = loginFails.get(req.ip) || { count: 0, until: 0 };
  rec.count += 1;
  if (rec.count >= 10) { rec.until = now() + 15 * 60 * 1000; rec.count = 0; }
  loginFails.set(req.ip, rec);
}
function loginSucceeded(req) { loginFails.delete(req.ip); }
app.use(express.static(path.join(__dirname, '..', 'public')));

const now = () => Date.now();
const fail = (res, code, bn, en) => res.status(code).json({ ok: false, error: { bn, en } });
const ok = (res, data) => res.json({ ok: true, ...data });

/* ------------------------------------------------------------------ auth */
async function accountFromReq(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const s = await db.one('SELECT * FROM sessions WHERE token = ?', [token]);
  if (!s || s.expires_at < now()) return null;
  return db.one('SELECT * FROM accounts WHERE id = ?', [s.account_id]);
}
async function requireAuth(req, res, next) {
  const acc = await accountFromReq(req);
  if (!acc) return fail(res, 401, 'আগে লগইন করুন', 'Please log in first');
  req.account = acc;
  next();
}
function publicAccount(a) {
  if (!a) return null;
  return {
    id: a.id, name: a.name, mobile: a.mobile, district: a.district,
    paymentMethod: a.payment_method, paymentNumber: a.payment_number,
    referralCode: a.referral_code, balancePaisa: a.balance_paisa,
    earnedPaisa: a.earned_paisa, createdAt: a.created_at,
  };
}
async function newSession(accountId) {
  const token = sec.makeToken();
  await db.q('INSERT INTO sessions (token, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    [token, accountId, now(), now() + SESSION_TTL]);
  return token;
}

app.post('/api/register', async (req, res) => {
  try {
    const { name, mobile, password, district = '', paymentMethod = '', paymentNumber = '', referralCode = '' } = req.body || {};
    if (!name || !mobile || !password) return fail(res, 400, 'নাম, মোবাইল ও পাসওয়ার্ড লাগবে', 'Name, mobile and password are required');
    if (String(password).length < 6) return fail(res, 400, 'পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে', 'Password must be at least 6 characters');
    if (!/^01[3-9]\d{8}$/.test(String(mobile))) return fail(res, 400, 'সঠিক বাংলাদেশি মোবাইল নম্বর দিন', 'Enter a valid Bangladeshi mobile number');
    if (await db.one('SELECT id FROM accounts WHERE mobile = ?', [mobile]))
      return fail(res, 400, 'এই মোবাইল দিয়ে আগেই অ্যাকাউন্ট খোলা হয়েছে — লগইন করুন', 'An account with this mobile already exists — please log in');

    let referredBy = '';
    if (referralCode) {
      const ref = await db.one('SELECT id FROM accounts WHERE referral_code = ?', [String(referralCode).trim().toUpperCase()]);
      if (ref) referredBy = ref.id;
    }
    let code = sec.makeReferralCode();
    while (await db.one('SELECT id FROM accounts WHERE referral_code = ?', [code])) code = sec.makeReferralCode();

    const salt = sec.makeSalt();
    const id = sec.uid('acc_');
    await db.q(
      'INSERT INTO accounts (id, name, mobile, pass_salt, pass_hash, district, payment_method, payment_number, referral_code, referred_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, String(name).trim(), mobile, salt, sec.hashSecret(password, salt), district, paymentMethod, paymentNumber, code, referredBy, now()]
    );
    const acc = await db.one('SELECT * FROM accounts WHERE id = ?', [id]);
    if (referredBy) {
      await db.q('INSERT INTO ref_bonuses (id, referrer_id, referred_id, amount_paisa, unlocked, created_at) VALUES (?, ?, ?, ?, 0, ?)',
        [sec.uid('rb_'), referredBy, id, REF_BONUS_PAISA, now()]);
      await addLedger(referredBy, 'referral_bonus_locked', REF_BONUS_PAISA, 'লকড রেফারেল বোনাস');
    }
    ok(res, { token: await newSession(id), account: publicAccount(acc) });
  } catch (e) { console.error(e); fail(res, 500, 'সার্ভার সমস্যা', 'Server error'); }
});

app.post('/api/login', async (req, res) => {
  try {
    const { mobile, password } = req.body || {};
    if (loginBlocked(req)) return fail(res, 429, 'অনেকবার ভুল চেষ্টা — ১৫ মিনিট পরে আবার চেষ্টা করুন', 'Too many failed attempts — try again in 15 minutes');
    const acc = await db.one('SELECT * FROM accounts WHERE mobile = ?', [mobile || '']);
    if (!acc || !sec.verifySecret(password || '', acc.pass_salt, acc.pass_hash)) {
      loginFailed(req);
      return fail(res, 401, 'মোবাইল বা পাসওয়ার্ড ভুল', 'Wrong mobile or password');
    }
    loginSucceeded(req);
    ok(res, { token: await newSession(acc.id), account: publicAccount(acc) });
  } catch (e) { console.error(e); fail(res, 500, 'সার্ভার সমস্যা', 'Server error'); }
});

app.post('/api/logout', requireAuth, async (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  await db.q('DELETE FROM sessions WHERE token = ?', [token]);
  ok(res, {});
});

app.get('/api/me', async (req, res) => {
  ok(res, { account: publicAccount(await accountFromReq(req)) });
});

app.post('/api/profile', requireAuth, async (req, res) => {
  const { name, district, paymentMethod, paymentNumber } = req.body || {};
  await db.q('UPDATE accounts SET name = ?, district = ?, payment_method = ?, payment_number = ? WHERE id = ?',
    [String(name || req.account.name).trim(), district ?? req.account.district, paymentMethod ?? req.account.payment_method, paymentNumber ?? req.account.payment_number, req.account.id]);
  ok(res, { account: publicAccount(await db.one('SELECT * FROM accounts WHERE id = ?', [req.account.id])) });
});

/* ------------------------------------------------------- public / stats */
app.get('/api/stats', async (req, res) => {
  const users = await db.one('SELECT COUNT(*) AS c FROM accounts');
  const done = await db.one("SELECT COUNT(*) AS c FROM submissions WHERE state = 'approved'");
  const paid = await db.one('SELECT COALESCE(SUM(amount_paisa), 0) AS s FROM withdrawals WHERE status = ?', ['paid']);
  const earned = await db.one('SELECT COALESCE(SUM(earned_paisa), 0) AS s FROM accounts');
  const feedRows = await db.q(
    `SELECT w.amount_paisa, w.method, w.decided_at, a.name, a.district
     FROM withdrawals w JOIN accounts a ON a.id = w.account_id
     WHERE w.status = 'paid' ORDER BY w.decided_at DESC LIMIT 20`);
  ok(res, {
    users: Number(users.c), completedTasks: Number(done.c),
    totalPaidPaisa: Number(paid.s) + 0, totalEarnedPaisa: Number(earned.s),
    feed: feedRows.map(r => ({
      firstName: String(r.name).split(' ')[0], district: r.district || '',
      amountPaisa: r.amount_paisa, method: r.method, at: r.decided_at,
    })),
  });
});

/* ----------------------------------------------------------------- tasks */
function publicTask(t, poster) {
  return {
    id: t.id, posterId: t.poster_id, posterName: poster ? poster.name : '',
    type: t.type_text, description: t.description, workLink: t.work_link,
    payPaisa: t.pay_paisa, slots: t.slots, slotsTaken: t.slots_taken,
    requiredScreenshots: t.required_screenshots, timeLimitHours: t.time_limit_hours,
    funded: !!t.funded, status: t.status, createdAt: t.created_at,
  };
}

app.get('/api/tasks', async (req, res) => {
  const rows = await db.q("SELECT * FROM tasks WHERE funded = 1 AND status = 'active' ORDER BY created_at DESC");
  const out = [];
  for (const t of rows) {
    const poster = await db.one('SELECT name FROM accounts WHERE id = ?', [t.poster_id]);
    out.push(publicTask(t, poster));
  }
  ok(res, { tasks: out });
});

app.get('/api/tasks/:id', async (req, res) => {
  const t = await db.one('SELECT * FROM tasks WHERE id = ?', [req.params.id]);
  if (!t) return fail(res, 404, 'কাজটি পাওয়া যায়নি', 'Task not found');
  const poster = await db.one('SELECT name FROM accounts WHERE id = ?', [t.poster_id]);
  ok(res, { task: publicTask(t, poster) });
});

app.post('/api/tasks', requireAuth, async (req, res) => {
  const b = req.body || {};
  const payPaisa = Math.round(Number(b.pay) * 100); // client sends taka, e.g. 2.50
  const slots = parseInt(b.slots, 10);
  const shots = parseInt(b.requiredScreenshots, 10);
  const hours = parseInt(b.timeLimitHours, 10);
  if (!b.type || !String(b.type).trim()) return fail(res, 400, 'কাজের ধরণ লিখুন', 'Type the task type / platform name');
  if (!b.description || !String(b.description).trim()) return fail(res, 400, 'কি কাজ লিখুন', 'Describe the work');
  if (!b.workLink || !/^https?:\/\//i.test(String(b.workLink))) return fail(res, 400, 'সঠিক কাজের লিংক দিন', 'Enter a valid work link');
  if (!Number.isFinite(payPaisa) || payPaisa < MIN_PAY_PAISA) return fail(res, 400, 'সর্বনিম্ন পারিশ্রমিক ৳০.৫০', 'Minimum pay is ৳0.50');
  if (payPaisa % 1 !== 0) return fail(res, 400, 'পয়সার ধাপে অঙ্ক দিন', 'Amount must be in whole paisa steps');
  if (!slots || slots < 1 || slots > 10000) return fail(res, 400, 'স্লট সংখ্যা ঠিক দিন', 'Enter a valid number of slots');
  if (!shots || shots < 1 || shots > 5) return fail(res, 400, 'স্ক্রিনশট ১–৫টির মধ্যে হবে', 'Required screenshots must be 1–5');
  if (![1, 3].includes(hours)) return fail(res, 400, 'সময়সীমা ১ বা ৩ ঘণ্টা হবে', 'Time limit must be 1 or 3 hours');

  const id = sec.uid('task_');
  await db.q(
    'INSERT INTO tasks (id, poster_id, type_text, description, work_link, pay_paisa, slots, required_screenshots, time_limit_hours, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [id, req.account.id, String(b.type).trim(), String(b.description).trim(), String(b.workLink).trim(), payPaisa, slots, shots, hours, now()]
  );
  const fee = Math.round(payPaisa * slots * COMMISSION_PCT / 100);
  ok(res, { taskId: id, fundingTotalPaisa: payPaisa * slots + fee, serviceFeePaisa: fee });
});

/* ----------------------------------------------------------- worker flow */
app.post('/api/tasks/:id/accept', requireAuth, async (req, res) => {
  const t = await db.one('SELECT * FROM tasks WHERE id = ?', [req.params.id]);
  if (!t || !t.funded || t.status !== 'active') return fail(res, 404, 'কাজটি এখন পাওয়া যাচ্ছে না', 'Task is not available');
  if (t.poster_id === req.account.id) return fail(res, 400, 'নিজের কাজ নিজে নেওয়া যাবে না', 'You cannot accept your own task');
  if (t.slots_taken >= t.slots) return fail(res, 400, 'সব স্লট ভরে গেছে', 'All slots are filled');
  const existing = await db.one("SELECT id FROM submissions WHERE task_id = ? AND worker_id = ? AND state IN ('accepted', 'pending', 'approved')", [t.id, req.account.id]);
  if (existing) return fail(res, 400, 'আপনি আগেই এই কাজটি নিয়েছেন', 'You already took this task');
  const id = sec.uid('sub_');
  await db.q('INSERT INTO submissions (id, task_id, worker_id, state, deadline_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, t.id, req.account.id, 'accepted', now() + t.time_limit_hours * 3600 * 1000, now()]);
  await db.q('UPDATE tasks SET slots_taken = slots_taken + 1 WHERE id = ?', [t.id]);
  ok(res, { submissionId: id, deadlineAt: now() + t.time_limit_hours * 3600 * 1000 });
});

app.post('/api/submissions/:id/proof', requireAuth, async (req, res) => {
  const s = await db.one('SELECT * FROM submissions WHERE id = ?', [req.params.id]);
  if (!s || s.worker_id !== req.account.id) return fail(res, 404, 'জমাটি পাওয়া যায়নি', 'Submission not found');
  if (s.state !== 'accepted') return fail(res, 400, 'এই কাজের প্রমাণ আগেই জমা হয়েছে', 'Proof was already submitted for this work');
  const t = await db.one('SELECT * FROM tasks WHERE id = ?', [s.task_id]);
  const images = Array.isArray(req.body && req.body.images) ? req.body.images : [];
  if (images.length !== t.required_screenshots)
    return fail(res, 400, `ঠিক ${t.required_screenshots}টি স্ক্রিনশট দিন`, `Submit exactly ${t.required_screenshots} screenshot(s)`);
  for (const img of images) {
    if (typeof img !== 'string' || !img.startsWith('data:image/') || img.length > MAX_PROOF_IMAGE_CHARS)
      return fail(res, 400, 'প্রতিটি প্রমাণ ছবি হতে হবে', 'Each proof must be an image');
  }
  await db.q("UPDATE submissions SET state = 'pending', proof_images = ?, proof_note = ?, submitted_at = ? WHERE id = ?",
    [JSON.stringify(images), String((req.body && req.body.note) || ''), now(), s.id]);
  ok(res, {});
});

app.get('/api/my/work', requireAuth, async (req, res) => {
  const rows = await db.q('SELECT * FROM submissions WHERE worker_id = ? ORDER BY created_at DESC', [req.account.id]);
  const out = [];
  for (const s of rows) {
    const t = await db.one('SELECT * FROM tasks WHERE id = ?', [s.task_id]);
    const poster = t ? await db.one('SELECT name FROM accounts WHERE id = ?', [t.poster_id]) : null;
    out.push({
      id: s.id, state: s.state, deadlineAt: s.deadline_at, submittedAt: s.submitted_at,
      task: t ? publicTask(t, poster) : null,
    });
  }
  ok(res, { work: out });
});

app.get('/api/my/tasks', requireAuth, async (req, res) => {
  const rows = await db.q('SELECT * FROM tasks WHERE poster_id = ? ORDER BY created_at DESC', [req.account.id]);
  ok(res, { tasks: rows.map(t => publicTask(t, req.account)) });
});

/* ------------------------------------------------- wallet / withdrawals */
async function addLedger(accountId, kind, amountPaisa, note) {
  await db.q('INSERT INTO ledger (id, account_id, kind, amount_paisa, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [sec.uid('led_'), accountId, kind, amountPaisa, note || '', now()]);
}
async function lockedBonusPaisa(accountId) {
  const r = await db.one('SELECT COALESCE(SUM(amount_paisa), 0) AS s FROM ref_bonuses WHERE referrer_id = ? AND unlocked = 0', [accountId]);
  return Number(r.s);
}

app.get('/api/wallet', requireAuth, async (req, res) => {
  const acc = await db.one('SELECT * FROM accounts WHERE id = ?', [req.account.id]);
  const withdrawals = await db.q('SELECT * FROM withdrawals WHERE account_id = ? ORDER BY created_at DESC', [req.account.id]);
  ok(res, {
    balancePaisa: acc.balance_paisa, earnedPaisa: acc.earned_paisa,
    bonusLockedPaisa: await lockedBonusPaisa(req.account.id),
    withdrawals: withdrawals.map(w => ({
      id: w.id, amountPaisa: w.amount_paisa, method: w.method, number: w.number,
      status: w.status, createdAt: w.created_at, decidedAt: w.decided_at,
    })),
  });
});

app.post('/api/withdrawals', requireAuth, async (req, res) => {
  const amountPaisa = Math.round(Number(req.body && req.body.amount) * 100);
  const method = String((req.body && req.body.method) || req.account.payment_method || '');
  const number = String((req.body && req.body.number) || req.account.payment_number || '');
  if (!['bKash', 'Nagad'].includes(method)) return fail(res, 400, 'বিকাশ বা নগদ বেছে নিন', 'Choose bKash or Nagad');
  if (!number) return fail(res, 400, 'পেমেন্ট নম্বর দিন', 'Enter the payment number');
  if (!Number.isFinite(amountPaisa) || amountPaisa < MIN_WITHDRAW_PAISA)
    return fail(res, 400, 'সর্বনিম্ন উত্তোলন ৳১০০', 'Minimum withdrawal is ৳100');
  const acc = await db.one('SELECT * FROM accounts WHERE id = ?', [req.account.id]);
  if (amountPaisa > acc.balance_paisa) return fail(res, 400, 'ব্যালেন্সে এত টাকা নেই', 'Insufficient balance');
  const id = sec.uid('wd_');
  await db.q('UPDATE accounts SET balance_paisa = balance_paisa - ? WHERE id = ?', [amountPaisa, acc.id]);
  await db.q('INSERT INTO withdrawals (id, account_id, amount_paisa, method, number, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, acc.id, amountPaisa, method, number, now()]);
  await addLedger(acc.id, 'withdrawal_hold', -amountPaisa, method);
  ok(res, { withdrawalId: id });
});

app.get('/api/history', requireAuth, async (req, res) => {
  const rows = await db.q('SELECT * FROM ledger WHERE account_id = ? ORDER BY created_at DESC LIMIT 200', [req.account.id]);
  ok(res, { history: rows.map(r => ({ id: r.id, kind: r.kind, amountPaisa: r.amount_paisa, note: r.note, at: r.created_at })) });
});

/* ------------------------------------------------------ ratings/disputes */
app.post('/api/submissions/:id/rate', requireAuth, async (req, res) => {
  const s = await db.one('SELECT * FROM submissions WHERE id = ?', [req.params.id]);
  if (!s || s.state !== 'approved') return fail(res, 404, 'অনুমোদিত কাজ পাওয়া যায়নি', 'Approved work not found');
  const t = await db.one('SELECT * FROM tasks WHERE id = ?', [s.task_id]);
  let toId = null;
  if (req.account.id === s.worker_id) toId = t.poster_id;
  else if (req.account.id === t.poster_id) toId = s.worker_id;
  else return fail(res, 403, 'শুধু সংশ্লিষ্টরাই রেটিং দিতে পারে', 'Only the worker or client can rate');
  const stars = parseInt(req.body && req.body.stars, 10);
  if (!stars || stars < 1 || stars > 5) return fail(res, 400, '১–৫ তারকা দিন', 'Give 1–5 stars');
  const existing = await db.one('SELECT id FROM ratings WHERE submission_id = ? AND from_id = ?', [s.id, req.account.id]);
  if (existing) return fail(res, 400, 'আগেই রেটিং দেওয়া হয়েছে', 'Already rated');
  await db.q('INSERT INTO ratings (id, task_id, submission_id, from_id, to_id, stars, comment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [sec.uid('rat_'), t.id, s.id, req.account.id, toId, stars, String((req.body && req.body.comment) || ''), now()]);
  ok(res, {});
});

app.get('/api/my/rating', requireAuth, async (req, res) => {
  const r = await db.one('SELECT COALESCE(AVG(stars), 0) AS avg_stars, COUNT(*) AS c FROM ratings WHERE to_id = ?', [req.account.id]);
  ok(res, { average: Number(r.avg_stars), count: Number(r.c) });
});

app.post('/api/disputes', requireAuth, async (req, res) => {
  const { taskId = '', submissionId = '', reason } = req.body || {};
  if (!reason || !String(reason).trim()) return fail(res, 400, 'সমস্যাটি লিখুন', 'Describe the problem');
  const id = sec.uid('dis_');
  await db.q('INSERT INTO disputes (id, reporter_id, task_id, submission_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, req.account.id, taskId, submissionId, String(reason).trim(), now()]);
  ok(res, { disputeId: id });
});

/* ------------------------------------------------------------------ admin */
let pinAttempts = { fails: 0, lockedUntil: 0 };

async function seedAdminPin() {
  const row = await db.one('SELECT id FROM admin_auth WHERE id = ?', ['main']);
  if (row) return;
  const pin = process.env.ADMIN_PIN || '123456';
  if (!process.env.ADMIN_PIN) console.warn('[BharosaKaj] ADMIN_PIN not set — seeding default PIN 123456. Set ADMIN_PIN and change it in the panel!');
  const salt = sec.makeSalt();
  await db.q('INSERT INTO admin_auth (id, pin_salt, pin_hash, updated_at) VALUES (?, ?, ?, ?)',
    ['main', salt, sec.hashSecret(pin, salt), now()]);
}

async function adminFromReq(req) {
  const token = req.headers['x-admin-token'];
  if (!token) return false;
  const s = await db.one('SELECT * FROM admin_sessions WHERE token = ?', [token]);
  return !!s && s.expires_at >= now();
}
async function requireAdmin(req, res, next) {
  if (!(await adminFromReq(req))) return fail(res, 403, 'অ্যাডমিন লক করা আছে — PIN দিন', 'Admin is locked — enter the PIN');
  next();
}

app.post('/api/admin/login', async (req, res) => {
  if (pinAttempts.lockedUntil > now())
    return fail(res, 429, 'অনেকবার ভুল PIN — কিছুক্ষণ পরে আবার চেষ্টা করুন', 'Too many wrong PINs — try again in a few minutes');
  const row = await db.one('SELECT * FROM admin_auth WHERE id = ?', ['main']);
  const pin = String((req.body && req.body.pin) || '');
  if (!row || !sec.verifySecret(pin, row.pin_salt, row.pin_hash)) {
    pinAttempts.fails += 1;
    if (pinAttempts.fails >= 5) { pinAttempts.lockedUntil = now() + 30 * 60 * 1000; pinAttempts.fails = 0; }
    return fail(res, 401, 'ভুল PIN', 'Wrong PIN');
  }
  pinAttempts.fails = 0;
  const token = sec.makeToken();
  await db.q('INSERT INTO admin_sessions (token, created_at, expires_at) VALUES (?, ?, ?)', [token, now(), now() + ADMIN_TTL]);
  ok(res, { adminToken: token });
});

app.post('/api/admin/change-pin', requireAdmin, async (req, res) => {
  const { currentPin, newPin } = req.body || {};
  if (!newPin || String(newPin).length < 4) return fail(res, 400, 'নতুন PIN অন্তত ৪ সংখ্যার হবে', 'New PIN must be at least 4 digits');
  const row = await db.one('SELECT * FROM admin_auth WHERE id = ?', ['main']);
  if (!sec.verifySecret(String(currentPin || ''), row.pin_salt, row.pin_hash))
    return fail(res, 401, 'বর্তমান PIN ভুল', 'Current PIN is wrong');
  const salt = sec.makeSalt();
  await db.q('UPDATE admin_auth SET pin_salt = ?, pin_hash = ?, updated_at = ? WHERE id = ?', [salt, sec.hashSecret(newPin, salt), now(), 'main']);
  ok(res, {});
});

app.get('/api/admin/dashboard', requireAdmin, async (req, res) => {
  const totals = await db.one('SELECT COALESCE(SUM(commission_paisa), 0) AS gross, COALESCE(SUM(referral_paisa), 0) AS referral, COUNT(*) AS c FROM commissions');
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const month = await db.one('SELECT COALESCE(SUM(commission_paisa - referral_paisa), 0) AS net FROM commissions WHERE created_at >= ?', [monthStart.getTime()]);
  const history = await db.q('SELECT * FROM commissions ORDER BY created_at DESC LIMIT 100');
  const pendingSubs = await db.q("SELECT * FROM submissions WHERE state = 'pending' ORDER BY submitted_at ASC");
  const subs = [];
  for (const s of pendingSubs) {
    const t = await db.one('SELECT * FROM tasks WHERE id = ?', [s.task_id]);
    const worker = await db.one('SELECT name FROM accounts WHERE id = ?', [s.worker_id]);
    subs.push({
      id: s.id, state: s.state, submittedAt: s.submitted_at,
      proofImages: s.proof_images ? JSON.parse(s.proof_images) : [], proofNote: s.proof_note,
      workerName: worker ? worker.name : '', task: t ? publicTask(t, null) : null,
    });
  }
  const pendingWd = await db.q("SELECT * FROM withdrawals WHERE status = 'pending' ORDER BY created_at ASC");
  const wds = [];
  for (const w of pendingWd) {
    const a = await db.one('SELECT name, district FROM accounts WHERE id = ?', [w.account_id]);
    wds.push({ id: w.id, amountPaisa: w.amount_paisa, method: w.method, number: w.number, createdAt: w.created_at, accountName: a ? a.name : '', district: a ? a.district : '' });
  }
  const disputes = await db.q("SELECT * FROM disputes WHERE status = 'open' ORDER BY created_at ASC");
  const allTasks = await db.q('SELECT * FROM tasks ORDER BY created_at DESC LIMIT 100');
  const tasks = [];
  for (const t of allTasks) {
    const poster = await db.one('SELECT name FROM accounts WHERE id = ?', [t.poster_id]);
    tasks.push({ ...publicTask(t, poster), fundingTotalPaisa: t.pay_paisa * t.slots + Math.round(t.pay_paisa * t.slots * COMMISSION_PCT / 100) });
  }
  ok(res, {
    commission: {
      totalNetPaisa: Number(totals.gross) - Number(totals.referral),
      monthNetPaisa: Number(month.net), approvals: Number(totals.c),
      history: history.map(h => ({ id: h.id, grossPaisa: h.gross_paisa, commissionPaisa: h.commission_paisa, referralPaisa: h.referral_paisa, at: h.created_at })),
    },
    pendingSubmissions: subs, pendingWithdrawals: wds,
    disputes: disputes.map(d => ({ id: d.id, reporterId: d.reporter_id, taskId: d.task_id, submissionId: d.submission_id, reason: d.reason, createdAt: d.created_at })),
    tasks,
  });
});

app.post('/api/admin/submissions/:id/approve', requireAdmin, async (req, res) => {
  const s = await db.one('SELECT * FROM submissions WHERE id = ?', [req.params.id]);
  if (!s || s.state !== 'pending') return fail(res, 404, 'যাচাইয়ের অপেক্ষায় থাকা জমা পাওয়া যায়নি', 'Pending submission not found');
  const t = await db.one('SELECT * FROM tasks WHERE id = ?', [s.task_id]);
  const worker = await db.one('SELECT * FROM accounts WHERE id = ?', [s.worker_id]);
  const gross = t.pay_paisa;
  const commission = Math.round(gross * COMMISSION_PCT / 100);
  let referralPaisa = 0, referralTo = '';
  if (worker.referred_by) {
    referralTo = worker.referred_by;
    referralPaisa = Math.round(commission * REFERRAL_OF_COMMISSION / 100);
  }
  await db.q("UPDATE submissions SET state = 'approved', decided_at = ? WHERE id = ?", [now(), s.id]);
  await db.q('UPDATE accounts SET balance_paisa = balance_paisa + ?, earned_paisa = earned_paisa + ? WHERE id = ?', [gross, gross, worker.id]);
  await addLedger(worker.id, 'task_earning', gross, t.type_text);
  if (referralTo && referralPaisa > 0) {
    await db.q('UPDATE accounts SET balance_paisa = balance_paisa + ?, earned_paisa = earned_paisa + ? WHERE id = ?', [referralPaisa, referralPaisa, referralTo]);
    await addLedger(referralTo, 'referral_bonus', referralPaisa, t.type_text);
  }
  if (worker.referred_by) {
    const wNow = await db.one('SELECT earned_paisa FROM accounts WHERE id = ?', [worker.id]);
    if (Number(wNow.earned_paisa) >= REF_BONUS_UNLOCK_EARN_PAISA) {
      const rb = await db.one('SELECT * FROM ref_bonuses WHERE referred_id = ? AND unlocked = 0', [worker.id]);
      if (rb) {
        await db.q('UPDATE ref_bonuses SET unlocked = 1 WHERE id = ?', [rb.id]);
        await db.q('UPDATE accounts SET balance_paisa = balance_paisa + ?, earned_paisa = earned_paisa + ? WHERE id = ?', [rb.amount_paisa, rb.amount_paisa, rb.referrer_id]);
        await addLedger(rb.referrer_id, 'referral_bonus_unlocked', rb.amount_paisa, 'রেফারেল বোনাস আনলক হয়েছে');
      }
    }
  }
  await db.q('INSERT INTO commissions (id, task_id, submission_id, worker_id, gross_paisa, commission_paisa, referral_to, referral_paisa, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [sec.uid('com_'), t.id, s.id, worker.id, gross, commission, referralTo, referralPaisa, now()]);
  ok(res, { creditedPaisa: gross, commissionPaisa: commission, referralPaisa });
});

app.post('/api/admin/submissions/:id/reject', requireAdmin, async (req, res) => {
  const s = await db.one('SELECT * FROM submissions WHERE id = ?', [req.params.id]);
  if (!s || s.state !== 'pending') return fail(res, 404, 'যাচাইয়ের অপেক্ষায় থাকা জমা পাওয়া যায়নি', 'Pending submission not found');
  await db.q("UPDATE submissions SET state = 'rejected', decided_at = ? WHERE id = ?", [now(), s.id]);
  await db.q('UPDATE tasks SET slots_taken = CASE WHEN slots_taken > 0 THEN slots_taken - 1 ELSE 0 END WHERE id = ?', [s.task_id]);
  ok(res, {});
});

app.post('/api/admin/withdrawals/:id/paid', requireAdmin, async (req, res) => {
  const w = await db.one('SELECT * FROM withdrawals WHERE id = ?', [req.params.id]);
  if (!w || w.status !== 'pending') return fail(res, 404, 'অপেক্ষমাণ উত্তোলন পাওয়া যায়নি', 'Pending withdrawal not found');
  await db.q("UPDATE withdrawals SET status = 'paid', decided_at = ? WHERE id = ?", [now(), w.id]);
  await addLedger(w.account_id, 'withdrawal_paid', 0, w.method);
  ok(res, {});
});

app.post('/api/admin/withdrawals/:id/reject', requireAdmin, async (req, res) => {
  const w = await db.one('SELECT * FROM withdrawals WHERE id = ?', [req.params.id]);
  if (!w || w.status !== 'pending') return fail(res, 404, 'অপেক্ষমাণ উত্তোলন পাওয়া যায়নি', 'Pending withdrawal not found');
  await db.q("UPDATE withdrawals SET status = 'rejected', decided_at = ? WHERE id = ?", [now(), w.id]);
  await db.q('UPDATE accounts SET balance_paisa = balance_paisa + ? WHERE id = ?', [w.amount_paisa, w.account_id]);
  await addLedger(w.account_id, 'withdrawal_refund', w.amount_paisa, w.method);
  ok(res, {});
});

app.post('/api/admin/disputes/:id/resolve', requireAdmin, async (req, res) => {
  const d = await db.one('SELECT * FROM disputes WHERE id = ?', [req.params.id]);
  if (!d || d.status !== 'open') return fail(res, 404, 'খোলা বিরোধ পাওয়া যায়নি', 'Open dispute not found');
  const decision = String((req.body && req.body.decision) || '');
  if (!decision.trim()) return fail(res, 400, 'সিদ্ধান্ত লিখুন', 'Write the decision');
  await db.q("UPDATE disputes SET status = 'resolved', decision = ?, resolved_at = ? WHERE id = ?", [decision.trim(), now(), d.id]);
  ok(res, {});
});

app.post('/api/admin/tasks/:id/fund', requireAdmin, async (req, res) => {
  const t = await db.one('SELECT * FROM tasks WHERE id = ?', [req.params.id]);
  if (!t) return fail(res, 404, 'কাজ পাওয়া যায়নি', 'Task not found');
  const total = t.pay_paisa * t.slots + Math.round(t.pay_paisa * t.slots * COMMISSION_PCT / 100);
  await db.q('UPDATE tasks SET funded = 1, funded_amount_paisa = ? WHERE id = ?', [total, t.id]);
  ok(res, { fundedAmountPaisa: total });
});

app.post('/api/admin/tasks/:id/status', requireAdmin, async (req, res) => {
  const status = (req.body && req.body.status) === 'paused' ? 'paused' : 'active';
  await db.q('UPDATE tasks SET status = ? WHERE id = ?', [status, req.params.id]);
  ok(res, {});
});

app.post('/api/admin/tasks/:id/delete', requireAdmin, async (req, res) => {
  await db.q('DELETE FROM tasks WHERE id = ?', [req.params.id]);
  ok(res, {});
});

/* ------------------------------------------------------------------- boot */
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return fail(res, 404, 'পাওয়া যায়নি', 'Not found');
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
db.init()
  .then(async (mode) => {
    await seedAdminPin();
    app.listen(PORT, () => console.log(`[BharosaKaj] listening on :${PORT} (db: ${mode})`));
  })
  .catch((e) => { console.error('DB init failed:', e); process.exit(1); });
