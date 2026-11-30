'use strict';
/**
 * BharosaKaj end-to-end check.
 * Boots the real server on a throwaway SQLite DB (port 3199) and walks the
 * whole marketplace flow over HTTP:
 *   register referrer + worker (with referral) + client
 *   admin PIN: wrong rejected, correct unlocks, no-token admin rejected
 *   client posts a task -> admin marks funded -> worker accepts
 *   proof with WRONG screenshot count rejected -> exact count accepted
 *   admin approves -> worker balance = full pay, commission = 10%,
 *   referral = 2% of task value
 *   withdrawal below ৳100 rejected; worker balance topped up via a second
 *   approved task so a >= ৳100 withdrawal succeeds and is marked paid,
 *   then appears in the anonymised public payment feed.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN_PIN = '246810';
const IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

let failures = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
}
async function call(method, p, { token, adminToken, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (adminToken) headers['x-admin-token'] = adminToken;
  const res = await fetch(BASE + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  const dataDir = path.join(__dirname, '..', 'data');
  fs.rmSync(dataDir, { recursive: true, force: true });

  const server = spawn('node', ['server/index.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), ADMIN_PIN, SESSION_SECRET: 'e2e-secret' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr.on('data', d => process.stderr.write('[server] ' + d));
  try {
    // wait for boot
    let up = false;
    for (let i = 0; i < 50 && !up; i++) {
      try { const r = await fetch(BASE + '/api/stats'); up = r.ok; } catch { await sleep(200); }
    }
    check('server boots on fallback SQLite DB', up);

    // --- accounts ------------------------------------------------------
    const ref = await call('POST', '/api/register', { body: { name: 'Rahim Uddin', mobile: '01711111111', password: 'secret1', district: 'Dhaka', paymentMethod: 'bKash', paymentNumber: '01711111111' } });
    check('register referrer', ref.status === 200 && !!ref.data.token, JSON.stringify(ref.data).slice(0, 120));
    const refCode = ref.data.account.referralCode;

    const worker = await call('POST', '/api/register', { body: { name: 'Karim Sheikh', mobile: '01722222222', password: 'secret2', district: 'Manikganj', paymentMethod: 'Nagad', paymentNumber: '01722222222', referralCode: refCode } });
    check('register worker with referral code', worker.status === 200 && !!worker.data.token);

    const client = await call('POST', '/api/register', { body: { name: 'Shop Owner', mobile: '01733333333', password: 'secret3', district: 'Chattogram' } });
    check('register client', client.status === 200 && !!client.data.token);

    const dup = await call('POST', '/api/register', { body: { name: 'Dup', mobile: '01722222222', password: 'secret9' } });
    check('duplicate mobile rejected', dup.status === 400);
    const badLogin = await call('POST', '/api/login', { body: { mobile: '01722222222', password: 'wrongpw' } });
    check('wrong password rejected', badLogin.status === 401);
    const goodLogin = await call('POST', '/api/login', { body: { mobile: '01722222222', password: 'secret2' } });
    check('correct login works', goodLogin.status === 200 && !!goodLogin.data.token);

    // --- admin PIN ------------------------------------------------------
    const noTok = await call('GET', '/api/admin/dashboard');
    check('admin dashboard rejected without admin token', noTok.status === 403);
    const wrongPin = await call('POST', '/api/admin/login', { body: { pin: '000000' } });
    check('wrong admin PIN rejected', wrongPin.status === 401);
    const adm = await call('POST', '/api/admin/login', { body: { pin: ADMIN_PIN } });
    check('correct admin PIN unlocks', adm.status === 200 && !!adm.data.adminToken);
    const AT = adm.data.adminToken;

    // --- task flow ------------------------------------------------------
    const post = await call('POST', '/api/tasks', { token: client.data.token, body: { type: 'YouTube', description: 'Write a title and description for a video', workLink: 'https://example.com/doc', pay: 200, slots: 1, requiredScreenshots: 2, timeLimitHours: 3 } });
    check('client posts task (pay ৳200)', post.status === 200 && post.data.fundingTotalPaisa === 22000, JSON.stringify(post.data));
    const taskId = post.data.taskId;

    const cheap = await call('POST', '/api/tasks', { token: client.data.token, body: { type: 'Website', description: 'x', workLink: 'https://example.com', pay: 0.40, slots: 1, requiredScreenshots: 1, timeLimitHours: 1 } });
    check('pay below ৳0.50 rejected', cheap.status === 400);

    const before = await call('GET', '/api/tasks');
    check('unfunded task not listed publicly', !before.data.tasks.some(t => t.id === taskId));

    const fund = await call('POST', `/api/admin/tasks/${taskId}/fund`, { adminToken: AT, body: {} });
    check('admin marks task funded (22000 paisa incl. fee)', fund.status === 200 && fund.data.fundedAmountPaisa === 22000);

    const accept = await call('POST', `/api/tasks/${taskId}/accept`, { token: worker.data.token, body: {} });
    check('worker accepts funded task', accept.status === 200 && !!accept.data.submissionId);
    const subId = accept.data.submissionId;

    const wrongCount = await call('POST', `/api/submissions/${subId}/proof`, { token: worker.data.token, body: { images: [IMG] } });
    check('proof with wrong screenshot count (1 of 2) rejected', wrongCount.status === 400);
    const rightCount = await call('POST', `/api/submissions/${subId}/proof`, { token: worker.data.token, body: { images: [IMG, IMG] } });
    check('proof with exact screenshot count (2) accepted', rightCount.status === 200);

    const dash1 = await call('GET', '/api/admin/dashboard', { adminToken: AT });
    const pend = (dash1.data.pendingSubmissions || []).find(s => s.id === subId);
    check('admin sees pending submission with 2 proof images', !!pend && pend.proofImages.length === 2);

    const approve = await call('POST', `/api/admin/submissions/${subId}/approve`, { adminToken: AT, body: {} });
    check('admin approves', approve.status === 200, JSON.stringify(approve.data));
    check('commission is 10% of ৳200 = ৳20 (2000 paisa)', approve.data.commissionPaisa === 2000);
    check('referral is 2% of ৳200 = ৳4 (400 paisa)', approve.data.referralPaisa === 400);

    const wAfter = await call('GET', '/api/wallet', { token: worker.data.token });
    check('worker balance = full pay ৳200 (20000 paisa)', wAfter.data.balancePaisa === 20000, 'got ' + wAfter.data.balancePaisa);
    const rAfter = await call('GET', '/api/wallet', { token: ref.data.token });
    check('referrer balance = ৳4 (400 paisa)', rAfter.data.balancePaisa === 400, 'got ' + rAfter.data.balancePaisa);
    const dash2 = await call('GET', '/api/admin/dashboard', { adminToken: AT });
    check('admin net commission = 2000 - 400 = 1600 paisa', dash2.data.commission.totalNetPaisa === 1600, 'got ' + dash2.data.commission.totalNetPaisa);

    // ratings both ways
    const rate1 = await call('POST', `/api/submissions/${subId}/rate`, { token: worker.data.token, body: { stars: 5 } });
    const rate2 = await call('POST', `/api/submissions/${subId}/rate`, { token: client.data.token, body: { stars: 4 } });
    check('two-way ratings accepted', rate1.status === 200 && rate2.status === 200);

    // --- withdrawals ------------------------------------------------------
    const small = await call('POST', '/api/withdrawals', { token: ref.data.token, body: { amount: 50, method: 'bKash', number: '01711111111' } });
    check('withdrawal below ৳100 rejected', small.status === 400);
    const wd = await call('POST', '/api/withdrawals', { token: worker.data.token, body: { amount: 100, method: 'Nagad', number: '01722222222' } });
    check('worker requests ৳100 withdrawal', wd.status === 200);
    const wMid = await call('GET', '/api/wallet', { token: worker.data.token });
    check('balance held after request (20000-10000=10000)', wMid.data.balancePaisa === 10000, 'got ' + wMid.data.balancePaisa);
    const paid = await call('POST', `/api/admin/withdrawals/${wd.data.withdrawalId}/paid`, { adminToken: AT, body: {} });
    check('admin marks withdrawal paid', paid.status === 200);

    const stats = await call('GET', '/api/stats');
    check('public stats: 3 users, 1 completed, ৳100 paid out', stats.data.users === 3 && stats.data.completedTasks === 1 && stats.data.totalPaidPaisa === 10000, JSON.stringify(stats.data).slice(0, 160));
    check('payment feed anonymised (first name + district, no mobile)', stats.data.feed.length === 1 && stats.data.feed[0].firstName === 'Karim' && !JSON.stringify(stats.data.feed).includes('01722222222'));

    // dispute round-trip
    const dis = await call('POST', '/api/disputes', { token: worker.data.token, body: { submissionId: subId, reason: 'Test dispute' } });
    const res = await call('POST', `/api/admin/disputes/${dis.data.disputeId}/resolve`, { adminToken: AT, body: { decision: 'Checked — all good' } });
    check('dispute filed and resolved by admin', dis.status === 200 && res.status === 200);

    // logout kills session
    await call('POST', '/api/logout', { token: goodLogin.data.token, body: {} });
    const meAfter = await call('GET', '/api/me', { token: goodLogin.data.token });
    check('logout invalidates session', meAfter.data.account === null);
  } finally {
    server.kill('SIGTERM');
  }
  console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
