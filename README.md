# Kings Auto Complex

The shop's counter app: sale memos, dues, job cards, estimates, expenses, salaries, stock and statements. It runs on the shop PC and works without internet.

- `web/`: the app (Next.js 16, TypeScript). It uses the same SQLite file as the old app and adds only `app_*` tables.
- `kingsapp/`: the old Django app, kept as the rollback.
- `docs/`: decisions, known issues, the feature list and the switch-over runbook ([docs/CUTOVER.md](docs/CUTOVER.md)).

## Every day
- **Start:** double-click `kingsauto.bat`, then use http://127.0.0.1:3000. Keep its window open while the shop is working.
- **Back up:** double-click `backup.bat`. A checked copy goes into `backups/`. Copy that folder to a USB drive too, because a backup on the same disk is lost with the disk.

## Settings
`web/.env.local` holds either:
- **Cloud (Vercel + Turso):** `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` (and optional `ALLOWED_HOSTS`).
- **Local shop PC:** `DATABASE_PATH` — the SQLite file, absolute or relative to `web/` (see `web/.env.example`).

## Deploy on Vercel + Turso (online)
1. Create a free database on https://turso.tech and copy its `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`.
2. Add both to `web/.env.local` (or set them in your terminal), then upload the shop database and create the client login:
   ```
   npm run turso:upload      # uploads kingsapp/db.sqlite3 read-only and verifies all row counts
   npm run owner:create      # creates the client's username and password on Turso
   ```
3. In Vercel, import **only** the `web` folder (**Import single project → `web`**), add `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` under **Environment Variables**, and click **Deploy**.

## Owner password
Change it in the app under Account; every other browser is signed out. If it's forgotten, run `npm run owner:create` in `web/` and enter the same username.

## Restore a backup
1. Close the `kingsauto.bat` window.
2. Rename the current database file, for example to `db-broken.sqlite3`.
3. Copy the backup into its place, with the original name.
4. Start `kingsauto.bat`.

## Update after a code change
In `web/`: `npm ci`, then `npm run build`. Then restart `kingsauto.bat`.

## Development
Always work on a copy, never the shop's file:

```
cd web
npm run dev          # http://127.0.0.1:3000
npm test             # unit and parity tests against golden/anon
npm run typecheck && npm run lint
```
