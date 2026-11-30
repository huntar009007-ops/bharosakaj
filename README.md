# ভরসা কাজ — BharosaKaj

**বিশ্বস্ত কাজ, হালাল আয় / Trusted Work, Honest Income**

A client-funded microtask marketplace. Clients post small tasks and fund them
up front (pay × slots + 10% service fee). Workers accept a task, finish it
within the time limit, and submit exactly the required number of screenshot
proofs. The admin reviews the proof; on approval the worker is credited the
**full** shown pay. The owner earns a 10% commission only on approved work,
and a referrer earns 20% of that commission (2% of task value) — paid from the
commission, never from worker pay, never on signups or deposits.

**There are no worker deposits, no activation fees, and no investment or
daily-income packages — by design.** All real cash movement (client funding,
bKash/Nagad payouts) happens manually off-platform; the app records funding
as declared by the client and confirmed by the admin ("mark funded"), and
withdrawals as requested by workers and marked paid by the admin.

## Features

- Bilingual UI — Bengali default, EN toggle. Mobile-first premium multi-colour design, bottom navigation.
- Accounts: register / login (mobile + password, PBKDF2-hashed), sessions, logout, per-account referral codes.
- Tasks: free-text type/platform name with suggestion chips, work description, work link, pay from ৳0.50, slots, required screenshots (1–5), 1h/3h deadline.
- Proof flow: accept → deadline starts → submit exactly the required number of screenshot images (stored in the DB) → admin approves/rejects.
- Wallet: integer-paisa balances, withdrawal requests from ৳100 via bKash/Nagad, admin-approved payouts.
- Two-way ratings after approval, disputes with recorded admin decisions.
- Transparency: live stats (users, completed tasks, total paid) and an anonymised payment-proof feed (first name + district + amount + method — no phone numbers).
- Admin panel: PIN-gated (hashed, rate-limited, changeable in-panel) — commission stats/history, submission review with proof grid, withdrawal queue, dispute inbox, task funding/pause/delete. All admin data and actions are rejected server-side without a valid admin session.
- The site starts **empty** — no seed or demo data.

## Tech

- Node.js ≥ 20, Express, single server serving a vanilla-JS SPA (no build step).
- Database: Neon Postgres via `DATABASE_URL` (`pg` driver). Without
  `DATABASE_URL`, it falls back to a local SQLite file (`data/bharosakaj.db`,
  built-in `node:sqlite`) — same schema, auto-created on boot.

## Run locally

```bash
npm install
cp .env.example .env   # set ADMIN_PIN (and DATABASE_URL if you have one)
npm start              # http://localhost:3000
```

Without `DATABASE_URL` it just works on SQLite. Try the full flow:
register two accounts (the second with the first one's referral code), post a
task, unlock Admin with your `ADMIN_PIN`, mark the task funded, accept it as
the worker, submit proof, approve it, and check the balances.

End-to-end test (starts its own server on a throwaway SQLite DB):

```bash
npm run test:e2e
```

## Deploy (GitHub → Neon → Render)

1. **GitHub** — push this repo:
   ```bash
   git init && git add . && git commit -m "BharosaKaj"
   git remote add origin https://github.com/<you>/bharosakaj-app.git
   git push -u origin main
   ```
2. **Neon** — create a free project at [neon.tech](https://neon.tech), copy
   the Postgres connection string (`postgres://…?sslmode=require`).
3. **Render** — New → Web Service → connect the GitHub repo (Render reads
   `render.yaml`: free plan, `npm install`, `npm start`). In Environment set:
   - `DATABASE_URL` = the Neon string
   - `ADMIN_PIN` = a private PIN only the owner knows (used once at first
     boot; change it later inside the admin panel)
   - `SESSION_SECRET` = long random string (render.yaml can generate it)
4. Deploy. Open the Render URL, register the owner's own account, and unlock
   Admin with the PIN to verify. Share that URL on Facebook — anyone can open
   it, register, and work.

> Keep `ADMIN_PIN` and `SESSION_SECRET` secret. Never commit a real `.env`.

## Money rules (single source of truth)

| Rule | Value |
|---|---|
| Minimum task pay | ৳0.50 (50 paisa) |
| Service fee | +10% on top of pay × slots, paid by client |
| Worker pay on approval | 100% of shown pay |
| Owner commission | 10% of task value, only on approval |
| Referral bonus | 20% of commission (= 2% of task value), only on approval |
| Minimum withdrawal | ৳100 via bKash / Nagad, admin-approved |
| Worker deposits / fees | **None. Ever.** |
