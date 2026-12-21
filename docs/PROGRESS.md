# Progress: Kings Auto Complex Rebuild (Next.js + TypeScript + /impeccable)

## Status: Full Next.js + TypeScript rebuild complete and verified

### Completed
1. **Root `package.json` & Offline Launcher (`kingsauto.bat`):**
   - Created root `F:\Kings Auto Complex\package.json` forwarding `dev`, `build`, `start`, `lint`, `typecheck`, `test`, and `owner:create` directly to `web/` so `npm run dev` works permanently from `F:\Kings Auto Complex`.
   - Configured `.npmrc` and `web/.npmrc` to keep npm cache on `F:\Kings Auto Complex\.cache\npm` (protecting the low-space `C:` drive).
   - Created root `kingsauto.bat` (keeping `kingsapp/kingsauto.bat` intact as rollback).
2. **Design System (`/impeccable` — Operate Mode, Code-first, Seed Key `488ac227`):**
   - Wrote `PRODUCT.md`, `.impeccable/config.json`, `.impeccable/surfaces/web-src-app-layout-tsx.md`, `DESIGN.md`, and `.impeccable/design.json`.
   - Implemented the **Precision Automotive Atelier Specification Folio** across light workspace, neutral obsidian Carbon Night-Shift dark mode, and black-on-white A4 portrait print.
   - Mechanical design detector (`detect.mjs --json web/src`): `[]` (0 findings).
   - Independent Finish Reviewer completed initial audit (`disposition: fix`, 8 material findings), followed by full fix batch + 2 Verdict Pass rounds -> **`disposition: ship`** (all scored fixes and regressions resolved).
3. **Database Compatibility & Owner-Approved Fixes (`web/src/lib/db.ts`, `web/src/server/*`):**
   - Zero changes to any legacy Django `main_*` table or column; runs on `data/db.work.sqlite3` via `DATABASE_PATH` in `web/.env.local` (live `kingsapp/db.sqlite3` untouched until cutover).
   - Additive `app_*` tables (`app_user`, `app_session`, `app_archived_entity`, `app_due_payment`, `app_sale_meta`, `app_report_prefs`).
   - Exact `Decimal.js` money math (`formatTaka` with `৳` and lakh grouping) and `Asia/Dhaka` date helpers (`todayInDhaka`, `YYYY-MM-DD`).
   - All confirmed bug fixes implemented and covered by Vitest tests:
     - Per-browser scrypt + HttpOnly cookie auth, rate-limited login, POST logout, Account password page, `proxy.ts` + action/route session guards.
     - Memo save never overwrites older customer dues; stores discount metadata and tracks partial-payment dues accurately.
     - Due collections validate `> 0` and `<= remaining`, and record per-payment dates for accurate monthly statements.
     - Staff and Service deletion blocked when historical records exist, with safe Deactivate/Restore.
     - Stock Sell persists decrements and blocks negative stock; Stock search works cleanly without crashing.
     - Salary paid status evaluates against the selected 15th–14th payroll period, and Edit excludes the payment's previous amount.
     - Monthly Statement prevents infinite redirect loops and isolates per-report remembered date ranges.
     - Confirmation dialog (`<dialog>`) before every destructive delete.
4. **Full Feature Coverage (36 App Router Routes + 73 Legacy Django Permanent Redirects):**
   - Executive Dashboard (`/`) with reversed settlement register, 12-month SVG profit chart, recent sale memos, MTD reconciliation, outstanding dues, job cards, and zero-stock alerts.
   - Counter: Sale Memo POS (`/sales/new` with keyboard shortcuts, returning-customer mobile lookup, 17 color presets + custom, `01` prefix enforcement), Sales Ledger (`/sales` with Today / Date Range print / By Service / All search), Workshop Job Cards (`/job-cards`, `/job-cards/new`, `/job-cards/[orderNo]`), Browser-only A4 Estimate / Quotation (`/estimates/new`).
   - Money: Customer Dues (`/dues`), Expenses (`/expenses`, `/expenses/new`, `/expenses/[id]/edit`), Salary & Payroll (`/salary`, `/salary/pay`, `/salary/[id]/edit`, `/salary/staff`, `/salary/staff/[id]`).
   - Inventory & Setup: Stock Register (`/stock`), Buy/Sell Stock (`/stock/move`), Parts/Items (`/items`), Services (`/services`), Staff (`/staff`), Cars (`/cars`).
   - Reports & Account: Reports Hub (`/reports`), Monthly Cash Sale & Profit Statement (`/reports/monthly`), Month-to-Month Statement (`/reports/month-to-month`), Account Security (`/account`).
   - All 73 legacy Django paths configured as permanent redirects in `web/next.config.ts`.
5. **Verification Evidence:**
   - `npm run typecheck` (`tsc --noEmit`): 0 errors
   - `npm run lint` (`eslint .`): 0 errors, 0 warnings
   - `npm run test` (`vitest run`): 10/10 tests passed (including 12 months of 2026 golden-master monthly statements & month-to-month `৳ 1,23,456.00` exact parity + all approved bug fixes)
   - `npm run build` (`next build`): 0 errors, 0 warnings, `output: "standalone"` built cleanly
   - Live `npm run dev` verified at `http://127.0.0.1:3000` (desktop `1366×768`, dark mode, mobile `390×844`, 0 console errors, 0 horizontal overflow)

### Before Live Shop Cutover
1. Make a fresh backup of `kingsapp/db.sqlite3`.
2. Update `DATABASE_PATH=../kingsapp/db.sqlite3` in `web/.env.local`.
3. Run `npm run owner:create` to set the owner's production username and password on the live database.
4. Start via `kingsauto.bat` or `npm run dev` / `npm run start`.
