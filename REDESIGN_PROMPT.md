# Kings Auto Complex — Next.js + TypeScript Rebuild · Master Prompt

> **How to use.** Edit section 0 if you disagree with a default. Then open Claude Code in `F:\Kings Auto Complex` and send:
> `Read REDESIGN_PROMPT.md and carry it out, starting with Phase 0.`
> Claude stops at each gate (G1–G5) and waits for your "go". To resume in a new session: `/context-restore`, then `Read docs/PROGRESS.md and continue.`

---

## 0. Decisions (edit before running)

| Topic | Default | Alternative |
|---|---|---|
| Quality bar | Work an agency would bill $10,000 for (§5) | — |
| Scope | Rebuild the staff app in Next.js + TypeScript with every feature in §3, plus a premium redesign | Set `PUBLIC_SITE: yes` below to add a public marketing site (Phase 5b) |
| Framework | Next.js (latest stable, App Router), React 19, TypeScript in `strict` mode | — |
| Backend | No separate backend: Server Components read data and Server Actions write it | Keep Django as a JSON API behind Next.js (keeps the Python money logic, but two servers to run) |
| Database | The current SQLite file and tables, unchanged, through Prisma. Clean names exist only in code | Drizzle instead of Prisma; PostgreSQL later |
| Auth | Better Auth with username and password, one owner account | Auth.js |
| UI | Tailwind CSS v4 + shadcn/ui, fully re-themed to `DESIGN.md`; lucide icons; React Hook Form + Zod | — |
| Tests | Vitest (logic and parity), Playwright (user journeys), axe (accessibility) | — |
| URLs | Clean new routes (§8); every old Django URL redirects permanently | Keep the old paths |
| Where it runs | The shop's Windows PC: a standalone production build started by `kingsauto.bat`, working offline. Needs Node.js LTS on that PC | Online hosting (e.g. Vercel); needs a hosted database instead of the SQLite file |
| Old app | Stays runnable as the parity reference and the rollback until the owner signs off, then moves to `legacy/`. Never deleted | — |
| Look | Brand-led: black, gold and steel, from the logo | — |
| Theme | Light workspace for long data-entry days, plus an intentional dark mode. Print is always black on white | Dark-first |
| After login | New Dashboard | New sale memo, as today |
| Money | `৳ 1,23,456.00`: BDT, lakh grouping, tabular figures | Western grouping |
| Dates | Shown as `20 Dec 2026`; "today" always means today in Asia/Dhaka | — |
| Language | English. The UI says "Staff"; the database keeps `stuff` | — |

`PUBLIC_SITE: no`

---

## 1. Goal

You are the lead engineer and design director on this rebuild. Kings Auto Complex is an auto-service workshop beside Kolka CNG Pump, Shagorika, P.C Road, Chattogram, Bangladesh. The staff run the whole shop from a Django app: sale memos, dues, job cards, estimates, expenses, salaries, stock and profit statements.

Rebuild it in Next.js and TypeScript as a premium, modern, fast app without losing anything it does today.

Success means all of:
1. **Feature parity:** every item in §3 works in the new app, with evidence.
2. **Money parity:** on the same data, every total and profit the new app shows equals the old app's (golden-master tests). The only exceptions are fixes the owner approved, each documented with a worked example.
3. The quality bar in §5 is met.
4. Login is secure and no secrets are in the code.
5. It starts from `kingsauto.bat`, works without internet, and every old bookmark still lands on the right page.
6. Switching over is safe: a tested cutover runbook, with the old app as a one-step rollback.

## 2. Project facts (verified by reading the code; re-check anything you depend on)

**Old app**
- Django 5.0.3 project in `kingsapp/` (`manage.py`), one app `main`: 14 models, 73 routes, function-based views in `main/views.py` (1,733 lines), 42 templates in `main/templates/main/`.
- Images in `kingsapp/static/`: `logo1.jpg` (5000×5000, 704 KB, login background), `logo.jpg` (852 KB), `logo_zoom.jpg` (nav), `sign.jpg` (the letterhead banner printed at the top of documents: black, a yellow car silhouette, and the shop name in English and Bangla, কিংস অটো কমপ্লেক্স).
- `kingsapp/db.sqlite3` holds live shop data, including customer mobile numbers and staff NID numbers. Treat it as private.
- UI: Bootstrap 4 and jQuery from CDNs, with a hover-only menu. `base.html` is the login page and `home.html` is empty. `admin.py` registers no models, so `/admin/` only manages users.
- Not a git repo. No `requirements.txt`. No tests. `kingsauto.bat` runs `python manage.py runserver`.
- Django isn't installed in this machine's Python 3.12 or 3.13, and Django 5.0 doesn't support 3.13, so run the old app with 3.12 (`py -3.12`).

**Data traps** (SQLite, as written by Django)
- Tables are named `main_<model>` (`main_sale`, `main_stuff`, …). Django also owns the `auth_*` and `django_*` tables.
- `DateField` values are stored as text `YYYY-MM-DD`. Some ORMs write SQLite dates in other formats, such as epoch numbers, and mixing formats in one column silently breaks date-range reports. Map date columns as strings in exactly this format.
- Money columns are decimals. Never do money math with a JS `number`.
- `Stuff` means staff.
- `Sale.customer_name` stores the customer's **mobile number**.
- `Sale.sale_total` is the **amount paid at the counter**, not the bill total. Unpaid amounts live in `Dues`.
- `Dues.memo_id` is a foreign key to `Sale.sale_id`, not to the memo number.
- `Jobcard.order_date` and `Stuff.join_date` are free text.

**This machine**
- Node 24.22.1, npm 11.19.1, pnpm 11.22.0.
- The C: drive is almost full. Put the npm cache, the pnpm store, Playwright browsers (`PLAYWRIGHT_BROWSERS_PATH`), the Python venv, backups and screenshots on F:.

## 3. Feature contract: all of this must work in the new app

Old Django paths are given for reference; the new routes are in §8. Copy this into `docs/FEATURE_INVENTORY.md` in Phase 0, add anything you find that's missing, and tick an item only with evidence (a test name or a screenshot).

**Sign-in.** Login page with the brand background. Logout. After login, go to the landing page chosen in §0.

**Sale memo** (old `/sale/`).
- Memo number shown = highest memo number + 1. Sale date.
- Any number of rows. Each row has: Staff · Mobile (always starts with `01`) · Car name · Color (17 presets plus a custom color) · Registration · Service (selecting one sets Total from the service charge) · Total · Discount % · Cash (paid now) · Due (automatic) · Status (Unpaid, Cash, bKash, Nagad, Card).
- Add and remove rows, live row and grand totals, an unsaved-changes warning, and validation before submit.
- On save: one sale record per row, storing the amount paid, plus a due record for each Unpaid row.

**Sales reports.**
- Today (old `/sales-list/`).
- Date range (old `/sales-list-previous/`): range remembered, total, print layout.
- By service per day (old `/sales-list-month/`): service totals and grand total.
- All sales (old `/sales-list-all/`): search by mobile and by registration.
- 20 rows per page, newest memo first. Delete a sale and return to the same page.

**Dues.**
- Outstanding dues, with search by mobile or car (old `/dues-list/`). Pending dues (old `/dues-list-pending/`).
- Collect a payment: partial payments allowed. It adds to the received amount and stamps today's date, and statements count it on that date.

**Expenses** (old "Cost").
- Multi-row entry for one date (name and amount), with a live total and confirmation before submit.
- Today, with total.
- Date range: remembered, total, print layout.
- All, with search and pagination. Edit and delete.

**Staff.** Create, list, edit and delete. Fields: join date, name, father's name, NID, address, mobile, monthly salary, duty days.

**Salary.**
- Pay salary: pick a staff member and a period (default 15th to 14th). It shows salary, already paid and remaining instantly. Pay an amount; paid status is set automatically.
- Payments list, with search by name. Edit (recomputes paid status) and delete.
- Staff overview, linking to each staff member's report for a period (received, remaining, status).

**Services.** Create, list, edit and delete: name and charge. The charge feeds the sale memo.

**Items (parts).** Create, list, edit and delete: name, cost and charge. Creating an item creates its stock row at quantity 0.

**Stock.**
- Buy or Sell: choose an item, see its current quantity instantly, enter a quantity, and see an automatic total. Today the Buy total is not recorded as an expense; keep it that way unless the owner says otherwise.
- Stock list: edit quantity, delete, search.

**Cars.** Create, list, edit and delete: name and color.

**Estimate / quotation** (old `/bill/`). Browser-only: nothing is saved.
- Header "ESTIMATE / QUOTATION" with the shop name and address.
- Ref, Date (defaults to today), Estimate no.
- Customer: name, address, phone. Vehicle: chassis, name, model year, model, engine no., registration.
- Line items: SL, description, service, qty, Taka, delete, with an automatic total.
- Engineer, service advisor, mobile, created by, technician, ref job no., ref est. no., mileage (km), remarks.
- Letterhead banner (`sign.jpg`), text areas that grow as you type, and an A4 print layout.

**Job card.**
- Automatic order no., date, and the same customer and vehicle block as the estimate.
- Table 1, customer requests "as per own words": category and labor charge, with a running total. Pressing Enter in a labor-charge field adds a row.
- Table 2, diagnosis "after diagnosis and inspection": reference by, diagnosis by.
- Table 3, materials: description, qty, price, requisition description, requisition qty, signature.
- Engineer and technician names. Print layout.
- List, search by order no. or customer, view (printable), delete.

**Reports hub.** Links to every list and statement.

**Monthly statement** (old `/monthly-statement/`).
- Date range: remembered, and defaulting to the last full month.
- Per day: sales, expenses, salaries and dues received, with grand totals.
- Profit = sales + dues received − expenses − salaries. Also today's profit.
- Today's sales by status (cash, bKash, Nagad, card, unpaid).
- (The old view also computes a 12-month table, but the page never displays it. It's a dashboard candidate, not a parity item.)
- Print layout with the letterhead banner.

**Month-to-month statement** (old `/month-to-month-statement/`). 12 two-month ranges (Jan–Feb through Dec–Jan). Each has its own editable, remembered range, with profit per range and a grand total. Print layout.

**Account** (replaces `/admin/`). The owner changes their password.

## 4. Known defects (found by reading the code)

Put these in `docs/KNOWN_ISSUES.md`, each with a reproduction.
- **Pre-approved** items get fixed by building the new app correctly.
- Items that **need approval** are ported exactly as they behave today until the owner approves a fix at G1. An approved fix changes its golden test deliberately, with a worked example.

1. **Login is shared by everyone (pre-approved).** Login state is a module-level flag (`globals.is_logged_in`). One login unlocks the app for every browser that can reach it, and anyone who opens `/` logs everybody out. The username and password are hard-coded in `check_login`, and some pages have no login check at all.
   - In the new app: real per-browser sessions; a session check in `proxy.ts` *and* inside every Server Action, route handler and page loader; rate-limited login; logout by POST.
   - **The live Django app stays exposed until cutover.** At G1, offer a small interim patch to the old app (Django's own auth), and recommend it if any other device can reach the shop PC.
2. **Secrets in settings (pre-approved).** `SECRET_KEY` is committed, with `DEBUG=True` and `ALLOWED_HOSTS=['*']`. The new app reads its secrets from `.env`, which is never committed.
3. **One-click deletes (pre-approved).** Every delete is a GET link with no confirmation. The new app deletes through Server Actions behind a confirmation dialog that names the record.
4. **Deleting staff or a service erases history (needs approval).** `on_delete=CASCADE` on `Sale.stuff`, `Salary.stuff` and `Sale.service` means deleting a staff member or a service also deletes their past sales, dues and salaries, which changes old statements. Proposal: block deletion when history exists, and offer "deactivate" instead.
5. **A sale memo can overwrite an old due (needs approval).** `create_sale` ends with `Dues.objects.filter(memo_id=memo_id)`. That foreign key points at `Sale.sale_id`, so this overwrites the due of whichever older sale has a *sale id* equal to the new *memo number*. `total_due_amount` also counts shortfalls on rows not marked Unpaid.
   - At G1, also report (never modify) existing dues that this bug may already have changed.
6. **Due collection has no checks.** `update_due` accepts over-payments and negative amounts, crashes on an empty field, and uses `float`.
   - Pre-approved: decimal math.
   - Needs approval: rejecting over-payments and negative amounts.
7. **Stock.**
   - Stock search and stock edit crash with a 500 error (pre-approved: the new app simply works).
   - "Sell item" never saves, so stock never goes down (needs approval: selling will start lowering stock).
8. **Edit sale is a stub.** `/edit-sale/<id>/` crashes and nothing links to it. Ask the owner whether to build it or drop it.
9. **The monthly statement can loop forever, and date ranges leak between reports (pre-approved).** An end date on or before the start date (including a one-day range) makes it redirect to itself forever. Four reports also share one remembered range.
   - In the new app, ranges live in the URL and each report remembers its own last range.
10. **Salary "paid" status uses the wrong period (needs approval).** `create_salary` checks payments in today's calendar month, while salary reports use the 15th-to-14th period.
11. **Time zone (pre-approved).** One `todayInDhaka()` helper everywhere.
12. **Hygiene (pre-approved).** CDN libraries, an unused `SaleForm`, a `current_month` frozen at import time, and 1.5 MB of logo JPEGs.

## 5. The quality bar ("$10,000")

- **Purpose-built:** it reads as Kings Auto Complex's own system (its brand, vocabulary and workflows), not a template.
- **Counter speed:** a sale memo can be entered entirely from the keyboard. Page changes feel instant, and every page is interactive in under a second on the shop PC.
- **Calm, dense, legible:** right-aligned tabular numbers, one color language for money status (paid, due, cash, bKash, Nagad, card), and hierarchy through size and weight rather than boxes.
- **Every state designed:** empty, loading, error, success, disabled, focus, hover and active.
- **One component per job** across all 40+ screens.
- **Paperwork:** printouts look like a professional dealership's.
- **No template tells:** no default-looking shadcn, no gradient blobs, no identical card grids, and no "sidebar + four stat cards + a chart" dashboard.

## 6. Rules

**Engineering**
- Follow `karpathy-guidelines` and `/ponytail`: the smallest complete change, no new dependency for a few lines, surgical diffs. Premium comes from design, not from more code.
- TypeScript `strict`, with no `any` and no `@ts-ignore`. `tsc --noEmit`, ESLint and `next build` must be clean before every commit.
- Server Components by default. Use `"use client"` only for interactive parts: memo rows, job card tables, the estimate, the salary and stock lookups, dialogs and charts.
- Every write is a Server Action that validates its input with Zod and checks the session first. Treat every action as a public endpoint.
- Business logic lives in `web/src/server/<module>/` as plain functions that take `today` as an argument, so tests can freeze the clock. Pages and actions call these functions; components never query the database.
- Money is a Prisma `Decimal` from the database to the screen, formatted by one `formatTaka()` (Intl `en-IN` grouping with ৳). Dates are `YYYY-MM-DD` strings, plus one `todayInDhaka()`.
- Assign memo and order numbers (highest + 1) inside the same transaction that saves the rows.
- **Database safety:**
  - Develop and test only against copies. The live file is touched only at cutover.
  - Keep every table and column. Changes are additive only (such as the auth tables), applied as reviewed SQL after a backup.
  - Never run `prisma migrate reset`, `prisma db push`, or anything with `--force-reset` or `--accept-data-loss` against shop data.
  - After the first `prisma db pull`, maintain the schema by hand; don't pull over it again.
  - Prove compatibility with a round-trip test: rows the new app writes must read correctly in the old Django app.
- Never commit `*.sqlite3`, `.env*`, backups, golden files made from real data, or screenshots of real data.
- One vertical slice per commit (Conventional Commits). The app builds and the tests pass after every commit.
- Only what's needed: no global state library, no TanStack Table unless a screen needs client-side sorting, no animation library for what CSS can do.
- Everything self-hosted: `next/font` (no runtime font requests), bundled icons, local images. No CDN at runtime.
- Before using any framework API, confirm it against the docs for the installed version (the `docs-lookup` agent). Next.js, Prisma, Better Auth, Tailwind and shadcn all change fast; for example, Next.js 16 renamed `middleware.ts` to `proxy.ts`.

**Design**
- `DESIGN.md` (repo root) is the single design source of truth, owned by `/impeccable` in **Operate** mode. Other skills feed research into it; none may write a competing design-system file.
- shadcn/ui is only the primitive layer: re-theme it completely from the `DESIGN.md` tokens. Magic UI and 21st.dev are for reference only, never on data-entry screens.
- Brand, from the logo and the letterhead banner: black, gold, yellow and steel; a crown-and-wrench mark; an angular italic wordmark; the Bangla name কিংস অটো কমপ্লেক্স (any font choice must render it). Bright gold text on white fails contrast, so use gold as a fill under near-black text, or a darkened gold for text.
- At most two font families, with tabular figures for every amount. The Taka sign ৳ (U+09F3) is in the Bengali block and many Latin fonts lack it. Check the chosen font; if it's missing, add a `unicode-range` fallback (a one-glyph subset of Noto Sans Bengali).
- Desktop-first at 1366×768 (the shop counter), fully usable at 390 px (the owner's phone), and A4 print.
- Printed documents keep every field, the letterhead banner, and the shop name and address. A4 portrait, black on white, table headers repeated across pages, no app chrome.
- Accessibility: WCAG 2.2 AA.
  - Visible focus, and full keyboard use of the memo and job card (Enter still adds a row).
  - A label on every input in a dynamic row.
  - Totals announced via `aria-live`.
  - Respect `prefers-reduced-motion`. No hover-only menus.
- Performance, measured on the shop PC:
  - First-load JS at most 200 KB per route, and CSS at most 50 KB (gzipped).
  - LCP under 1.5 s, CLS under 0.1, INP under 200 ms.
  - Server-side search and pagination.

**Skill roles.** Use each skill for this job only.
- **Engineering discipline:** `karpathy-guidelines`, `/ponytail` (full), `ponytail-review`, `ponytail-audit`, `ponytail-debt`.
- **Current docs:** the `docs-lookup` agent, before using any framework API.
- **Next.js, React and TypeScript:** `nextjs-turbopack`, `react-patterns`, `react-performance`, `frontend-patterns`, `frontend-a11y`, `prisma-patterns`, `react-testing`, `e2e-testing`, `tdd-workflow`.
- **Design lead:** `/impeccable`. It owns `PRODUCT.md` and `DESIGN.md`.
- **Design research only:**
  - `ui-ux-pro-max` with `--design-system` and `--stack nextjs`, but never `--persist`.
  - `redesign-existing-projects`.
  - `high-end-visual-design`.
- **Components:** the shadcn MCP first, then the Magic UI and 21st.dev MCPs for reference. `ui-ux-pro-max:ui-styling` for shadcn and Tailwind patterns.
- **Directions for the owner to choose from:** `/design-shotgun`.
- **Independent second opinion:** `/hallmark audit`. Use `/hallmark` itself only for the optional public site.
- **Long files:** `full-output-enforcement`, so nothing is truncated or left as a placeholder.
- **Browser, QA and plan reviews (gstack):** `/browse`, `/qa`, `/design-review`, `/plan-eng-review`, `/plan-design-review`, `/benchmark`, `/review`, `/careful`, `/context-save`.
- **ECC agents:**
  - Planning: `planner`, `architect`.
  - Building and tests: `tdd-guide`, `e2e-runner`, `build-error-resolver`, `performance-optimizer`.
  - Review: `typescript-reviewer`, `react-reviewer`, `code-reviewer`, `security-reviewer`, `a11y-architect`.
  - The golden-master scripts: `python-reviewer`.
- **Charts:** `dataviz`.
- **Interaction detail:** `make-interfaces-feel-better`, `emil-design-eng`.

**Process**
- Stop at every gate and wait for "go". Report in the §9 format.
- Keep `docs/PROGRESS.md` current: phase, slice, done, next, open questions. Before the context gets long, update it and run `/context-save`.
- Ask when a business rule is unclear. Never guess about money.

## 7. Phases and gates

### Phase 0: Safety net, baseline and golden master (old app only; no new code yet)
1. Turn on `/careful`. Run `git init` in `F:\Kings Auto Complex`.
   - Add a `.gitignore` for `.venv/`, `node_modules/`, `.next/`, `*.sqlite3`, `.env*`, `backups/`, `golden/real/`, `docs/screenshots/`, `coverage/`, `test-results/`, `playwright-report/` and `__pycache__/`.
   - Commit the code exactly as it is.
2. Copy `db.sqlite3` to `backups/db-YYYYMMDD-HHMM.sqlite3`. Add `DJANGO_DB_PATH` support to the old settings (default unchanged), so the old app can run against copies.
3. Old-app environment:
   - A Python 3.12 venv on F:.
   - A pinned `kingsapp/requirements.txt` (Django 5.0.3, python-dateutil) and `requirements-dev.txt` (freezegun).
   - Run the old app on a copy and confirm `manage.py check` passes.
4. Use `/browse` to screenshot every old page at 1366×768 and 390×844, plus the print preview of every printable page. Save them in `docs/screenshots/before/`.
5. Write `docs/FEATURE_INVENTORY.md`: start from §3 and extend it with every route, form field, script behavior, calculation and print layout you find.
6. Build the golden master in `tools/golden/` (Python, run in the old app's venv; reviewed by `python-reviewer`).
   - **Anonymized copy:** make `db.anon.sqlite3`, replacing names, mobiles, NIDs and addresses with fakes but keeping every amount, date and relation. Committed fixtures come only from this copy.
   - **Read side:** freeze the clock (freezegun) and set the old app's login flag. Request every report through Django's test client (with `setup_test_environment()`, so `response.context` is available) and save the numbers as JSON:
     - sales lists and totals, and by-service totals
     - dues and expenses
     - salary lists and per-staff reports
     - stock, and job cards with their rows
     - the monthly statement for each of the last 12 months
     - the month-to-month table
   - **Write side:** on a scratch copy, post scenario forms to the old views and save the resulting row changes as JSON:
     - a mixed-status memo
     - a partial due collection
     - multi-row expenses
     - salary pay and edit
     - item create, stock buy and stock sell
     - job card create
     - every delete
   - These JSON files are the parity oracle for every Phase 4 slice. Output from real data goes in `golden/real/`, which is never committed.
7. Run `ponytail-audit` and merge its findings with §4 into `docs/KNOWN_ISSUES.md`: severity, reproduction, proposed fix, and whether approval is needed. Include the report-only data audit from §4 item 5.

**G1:** the owner approves the inventory, picks which fixes to make, and decides on the interim login patch for the live app.

### Phase 1: Design direction
1. Run `/impeccable init` to write `PRODUCT.md`.
   - Users: the owner, counter staff, service advisors and engineers.
   - Scene: the shop counter PC at 1366×768, rush hours, customers waiting, printed paperwork.
   - Top jobs: enter a memo, open a job card, print an estimate, collect a due, close the day or month.
2. Research, with notes in `docs/design/research.md`:
   - `ui-ux-pro-max --design-system` for a car-service workshop management app, with high density and low motion; `--stack nextjs` for implementation guidance.
   - A `redesign-existing-projects` audit of the old UI: what to throw away.
   - The `high-end-visual-design` standards.
3. Use `/design-shotgun` to produce three clearly different directions. Show each on the Dashboard, the Sale memo and the printed Job Card, with its palette, type pairing, density and navigation pattern. If it can't run here, build three static HTML mockups in `docs/design/directions/`.

**G2:** the owner picks a direction, or combines them.

4. Lock `DESIGN.md` with `/impeccable` (shape, then new-work). Cover:
   - tokens: color (including semantic status colors), type scale, spacing, radius, elevation, motion, written so they map one-to-one onto Tailwind v4 theme variables and shadcn CSS variables
   - the layout grid
   - components and their states
   - print rules and accessibility rules
   - money and date formatting

### Phase 2: Architecture and plan
1. Use the `planner` and `architect` agents to write `docs/ARCHITECTURE.md` and `docs/IMPLEMENTATION_PLAN.md`. Cover:
   - folder structure, the data layer (Prisma introspection and name mapping) and auth
   - the route map, with a redirect for every old URL (§8)
   - shadcn components to use versus custom ones
   - forms and validation; money and date helpers
   - the parity test strategy
   - building and running on the shop PC; cutover and rollback
   - risks, the order of the slices, and the Phase 5 candidates
2. Confirm every library choice and API against current docs (`docs-lookup` agent) before writing it into the plan.
3. Review the plan with `/plan-eng-review` and `/plan-design-review`, and fold in what they find.

**G3:** the owner approves the plan and ticks which Phase 5 extras to build. No Next.js code exists before this gate.

### Phase 3: Foundation
1. **Scaffold `web/`.**
   - Use `create-next-app`: TypeScript, App Router, Tailwind, ESLint, `src/`. Use pnpm, with its store and the npm cache on F:. Add Prettier.
   - Initialise shadcn/ui through the shadcn MCP and theme it from the `DESIGN.md` tokens.
2. **Data layer.**
   - Run `prisma db pull` against the anonymized copy.
   - Rename models and fields to clean names with `@@map`/`@map` (for example `Staff` → `main_stuff`, `customerMobile` → `customer_name`, `amountPaid` → `sale_total`).
   - Map date columns as strings, and leave Django's internal tables out of the schema.
   - Check: row counts and money sums per table equal the old app's, and the round-trip test passes.
3. **Core helpers**, with unit tests: `money.ts`, `dates.ts` (`todayInDhaka`, month ranges, the 15th-to-14th salary period) and `db.ts`.
4. **Auth.**
   - Better Auth with username and password. Add its tables with a reviewed, additive SQL migration.
   - Create the owner account with a CLI script (`pnpm owner:create`). The password is typed in, never stored in code.
   - Session checks in `proxy.ts` and in every action and loader. Rate-limited login, POST logout, and the Account page.
5. **Shell.**
   - `(auth)` and `(app)` route groups, plus a print layout.
   - A sidebar, and a top bar with global search and quick actions.
   - `loading.tsx`, `error.tsx` and `not-found.tsx`.
   - Toast and confirmation dialog.
   - Data table with server-side search, filters and pagination in the URL.
   - Page header, form field, money input and status badge.
   - A date-range picker that keeps the range in the URL and remembers each report's last range.
6. **Redirects.** Add permanent redirects in `next.config` for every route in `kingsapp/main/urls.py`. Old create, update and delete URLs redirect to the matching list and never perform the action.
7. **Review** with the `security-reviewer` and `typescript-reviewer` agents, and run `/design-review --build` on the shell.

### Phase 4: Port module by module
Order: Sale memo → sales reports → dues → job cards → estimate → expenses → salary → stock and items → services, staff and cars → reports and statements → dashboard.

For each slice:
1. Re-read the old view, template and script, and list the module's inventory items and golden files.
2. Write parity tests from the golden JSON first and watch them fail (`tdd-guide`).
3. Build it:
   - domain functions in `src/server/<module>/`, Zod schemas and Server Actions
   - then the page (a Server Component), and only the client components it needs
   - keep today's keyboard behavior (Enter adds a row; mobile starts with `01`) and the print layout
4. Verify:
   - Vitest, `tsc`, lint and build.
   - Use `/browse` to compare old and new side by side, including print preview, then run `/impeccable polish`.
   - Review with the `typescript-reviewer`, `react-reviewer` and `code-reviewer` agents and `ponytail-review`, and fix every CRITICAL and HIGH finding.
5. Tick the inventory with evidence, update `docs/PROGRESS.md`, and commit.

**G3b:** after the Sale memo slice, stop for the owner's feedback. That screen sets the pattern for every other one.

### Phase 5: Premium extras (only those ticked at G3)
Candidates:
- Dashboard charts with `dataviz` (prefer server-rendered SVG; load any chart library only on chart pages).
- A Ctrl+K command palette and global search by memo no., mobile, registration or job card no.
- Memo keyboard shortcuts (add a row, save) with visible hints.
- Auto-filling car details from a returning customer's mobile number.
- Date presets: Today, This month, Last month, Salary period (15th–14th).
- A dark-mode toggle.
- Restrained motion with `/impeccable animate`, `make-interfaces-feel-better` and `emil-design-eng`.

### Phase 5b: Public site (only if `PUBLIC_SITE: yes`)
- A separate static-export Next.js site in `public-site/`, built with `/hallmark` in the same brand, with no link into the shop app.
- Pages: home, services, about, and contact (phone, address, map).
- Ask the owner for real photos. Never invent reviews, numbers or claims.

### Phase 6: QA and hardening
1. Run `/qa` through every inventory item. Have the `e2e-runner` agent write Playwright (TypeScript) journeys, with axe checks on every page:
   - login → a 3-row memo (cash, bKash, unpaid) → today's list → collect the due → monthly statement totals
   - job card → view → print
   - estimate → print
   - expenses → today's total
   - a partial salary payment → the salary report
   - a stock buy and sale
   - every old URL redirects
2. Full parity run, locally, on a copy of the real DB: regenerate the golden JSON from the old app and compare it with the new app for the last 12 months. There must be zero unexplained differences.
3. Screenshot at 1366, 1024, 768 and 390, plus every print preview, into `docs/screenshots/after/`.
4. Audit and review:
   - `/impeccable audit`, the `a11y-architect` agent and `frontend-a11y`.
   - `/benchmark` and `react-performance` (bring in `performance-optimizer` if over budget).
   - The `security-reviewer` agent.
   - `/hallmark audit web/src` as a second opinion.
   - `verification-loop`, then `/review` on the full diff.
5. Dry-run the cutover runbook on a copy, including the rollback.

**G4:** owner walkthrough and acceptance.

### Phase 7: Cutover and handover
1. **Production build** on Windows (`output: "standalone"`).
   - `kingsauto.bat` starts the server on 127.0.0.1, or on the LAN address if other devices need it, and opens the browser.
   - Install Node.js LTS on the shop PC.
2. **`docs/CUTOVER.md`:** backup → stop the old app → point the new app at the live DB → smoke checks (the next memo number continues, today's totals match).
   - Rollback: stop the new app and start the old one on the same file. This works because the tables are unchanged.

**G5:** the owner chooses when to cut over. Then run the runbook.

3. Keep the old app runnable for 30 days. After that, with the owner's OK, move it to `legacy/`. Never delete it.
4. Handover:
   - `README.md`: run, change password, back up and restore, update.
   - A one-click backup script.
   - Run `/document-release` and `ponytail-debt`.
   - Write `CHANGELOG.md`, and include the before and after screenshots.

## 8. Sitemap (new routes; refine in Phase 2)

```
/login                     Sign in                        old: /
/                          Dashboard (new): today's sales, dues collected, expenses, profit,
                           sales by payment type, outstanding dues, 12-month profit,
                           latest memos and job cards, items at 0 stock
Counter
  /sales/new               New sale memo                  old: /sale/
  /sales                   Today · range · by service · all (search)
                           old: /sales-list/ /sales-list-previous/ /sales-list-month/ /sales-list-all/
  /job-cards               List + search                  old: /jobcard_list/
  /job-cards/new           New job card                   old: /job-card/
  /job-cards/[orderNo]     View + print                   old: /view_jobcard/<id>
  /estimates/new           Estimate / quotation           old: /bill/
Money
  /dues                    Outstanding · pending          old: /dues-list/ /dues-list-pending/
  /expenses                Today · range · all            old: /costs-list-day/ /costs-list-month/ /costs-list/
  /expenses/new            Add expenses                   old: /cost/
  /salary                  Payments + search              old: /salary-list/
  /salary/pay              Pay salary                     old: /salary/
  /salary/staff            Staff overview                 old: /salary/view
  /salary/staff/[id]       Staff salary report            old: /salary_report/<id>/
Inventory
  /stock                   Stock list + search            old: /stock_list/
  /stock/move              Buy / sell                     old: /stock/
  /items                   Items (parts)                  old: /item/ /item-list/
Setup (each with /new and /[id]/edit)
  /services                                               old: /service/ /service-list/
  /staff                                                  old: /stuff/ /stuff-list/
  /cars                                                   old: /car/ /car-list/
Reports
  /reports                 Hub                            old: /reports/
  /reports/monthly         Monthly statement              old: /monthly-statement/
  /reports/month-to-month  Month-to-month statement       old: /month-to-month-statement/
/account                   Change password                replaces /admin/

Top bar on every page: global search · New sale · New job card · New estimate · Add expense
```

## 9. Gate report format

At every gate, report in this order, in plain language:
1. **Done:** what changed, with commit hashes.
2. **Evidence:** the tests run and their results, and the screenshot folder.
3. **Inventory:** X of Y items ticked; parity: X of Y golden checks passing.
4. **Decisions needed:** numbered questions, each with your recommendation.
5. **Risks**, and anything you skipped.
6. **Next step.**

## 10. Done means

- Every inventory item is ticked with evidence. Vitest and Playwright are green, with at least 80% coverage of `web/src/server` and `web/src/lib`.
- There are zero unexplained differences from the golden master on the real-data copy, and approved changes are documented with worked examples.
- `tsc --noEmit`, ESLint and `next build` are clean, with no `any`.
- The WCAG 2.2 AA audit is clean, the sale memo works keyboard-only, and every printable page is verified on A4.
- It works offline, starts from `kingsauto.bat`, and every old URL redirects.
- No CRITICAL or HIGH findings are open, and no secrets are in the code.
- The database, `.env`, backups, real-data golden files and screenshots are not in git.
- The cutover runbook and the rollback have passed a dry run.

**Start now with Phase 0, step 1. Don't create the Next.js app before G3.**
