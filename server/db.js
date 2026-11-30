'use strict';
/**
 * Thin data layer for BharosaKaj.
 *
 * - Production: Neon Postgres via the `pg` driver, using DATABASE_URL.
 * - Local/dev:   built-in `node:sqlite` file DB when DATABASE_URL is absent.
 *
 * All SQL in the app is written with `?` placeholders and simple types
 * (TEXT / INTEGER) so the exact same statements run on both backends.
 * Money is ALWAYS integer paisa. Timestamps are epoch milliseconds (INTEGER).
 * All primary keys are app-generated TEXT ids (no AUTOINCREMENT / SERIAL),
 * which keeps the schema identical across Postgres and SQLite.
 */
const fs = require('fs');
const path = require('path');

let mode = null; // 'pg' | 'sqlite'
let pool = null;
let sqliteDb = null;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    mobile TEXT NOT NULL UNIQUE,
    pass_salt TEXT NOT NULL,
    pass_hash TEXT NOT NULL,
    district TEXT DEFAULT '',
    payment_method TEXT DEFAULT '',
    payment_number TEXT DEFAULT '',
    referral_code TEXT NOT NULL UNIQUE,
    referred_by TEXT DEFAULT '',
    balance_paisa INTEGER NOT NULL DEFAULT 0,
    earned_paisa INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS admin_auth (
    id TEXT PRIMARY KEY,
    pin_salt TEXT NOT NULL,
    pin_hash TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS admin_sessions (
    token TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    poster_id TEXT NOT NULL,
    type_text TEXT NOT NULL,
    description TEXT NOT NULL,
    work_link TEXT NOT NULL,
    pay_paisa INTEGER NOT NULL,
    slots INTEGER NOT NULL,
    slots_taken INTEGER NOT NULL DEFAULT 0,
    required_screenshots INTEGER NOT NULL DEFAULT 1,
    time_limit_hours INTEGER NOT NULL DEFAULT 3,
    funded INTEGER NOT NULL DEFAULT 0,
    funded_amount_paisa INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS submissions (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    worker_id TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'accepted',
    deadline_at INTEGER NOT NULL,
    proof_images TEXT DEFAULT '',
    proof_note TEXT DEFAULT '',
    submitted_at INTEGER DEFAULT 0,
    decided_at INTEGER DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS commissions (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    submission_id TEXT NOT NULL,
    worker_id TEXT NOT NULL,
    gross_paisa INTEGER NOT NULL,
    commission_paisa INTEGER NOT NULL,
    referral_to TEXT DEFAULT '',
    referral_paisa INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS withdrawals (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    amount_paisa INTEGER NOT NULL,
    method TEXT NOT NULL,
    number TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL,
    decided_at INTEGER DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS ratings (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    submission_id TEXT NOT NULL,
    from_id TEXT NOT NULL,
    to_id TEXT NOT NULL,
    stars INTEGER NOT NULL,
    comment TEXT DEFAULT '',
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS disputes (
    id TEXT PRIMARY KEY,
    reporter_id TEXT NOT NULL,
    task_id TEXT DEFAULT '',
    submission_id TEXT DEFAULT '',
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    decision TEXT DEFAULT '',
    created_at INTEGER NOT NULL,
    resolved_at INTEGER DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS ledger (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    amount_paisa INTEGER NOT NULL,
    note TEXT DEFAULT '',
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ref_bonuses (
    id TEXT PRIMARY KEY,
    referrer_id TEXT NOT NULL,
    referred_id TEXT NOT NULL UNIQUE,
    amount_paisa INTEGER NOT NULL,
    unlocked INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
];

function toPgSql(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => '$' + ++i);
}

async function init() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg');
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
    });
    mode = 'pg';
    for (const stmt of SCHEMA) await pool.query(stmt.replace(/ INTEGER/g, ' BIGINT'));
  } else {
    const { DatabaseSync } = require('node:sqlite');
    const dir = path.join(__dirname, '..', 'data');
    fs.mkdirSync(dir, { recursive: true });
    sqliteDb = new DatabaseSync(path.join(dir, 'bharosakaj.db'));
    mode = 'sqlite';
    for (const stmt of SCHEMA) sqliteDb.prepare(stmt).run();
  }
  return mode;
}

/** Run a query and return all rows as plain objects. */
async function q(sql, params = []) {
  if (mode === 'pg') {
    const res = await pool.query(toPgSql(sql), params);
    return res.rows;
  }
  const stmt = sqliteDb.prepare(sql);
  if (/^\s*(insert|update|delete|create|replace)/i.test(sql)) {
    stmt.run(...params);
    return [];
  }
  return stmt.all(...params);
}

/** First row or null. */
async function one(sql, params = []) {
  const rows = await q(sql, params);
  return rows.length ? rows[0] : null;
}

module.exports = { init, q, one, getMode: () => mode };
