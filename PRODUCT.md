# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Next.js (App Router), React 19, TypeScript (`strict`), Tailwind CSS v4, SQLite (preserving the existing Django schema in `main_*` tables with additive auth/ledger tables), Vitest, running offline locally on Windows via `npm run dev` / `kingsauto.bat` (root `package.json` forwarding to `web/`).

## Users

- **Shop Owner:** Monitors daily/monthly cash flow, profits, dues, payroll, and workshop performance on the counter PC (1366×768) and mobile phone (390px).
- **Counter Staff & Cashiers:** Enter high-velocity multi-row sale memos during rush hours, collect customer dues, record daily expenses, and process staff salary advances.
- **Service Advisors & Workshop Engineers:** Create and print A4 customer Estimates/Quotations and Job Cards with customer requests, inspection diagnoses, and store/workshop material requisitions.

## Product Purpose

Kings Auto Complex Operations System is the internal workshop management, counter point-of-sale, billing, payroll, inventory, and financial reporting software for Kings Auto Complex (Chattogram, Bangladesh). Success means counter staff complete memos entirely from the keyboard in seconds, every Taka in sales/dues/expenses/salaries/statements reconciles accurately, printed A4 estimates/job cards/statements look like a flagship automotive dealership's paperwork, and the app runs offline reliably on the shop PC.

## Positioning

A bespoke, single-shop automotive service operations cockpit built around Bangladesh workshop realities: multi-service vehicle memos with 01-prefix mobile numbers, Cash/bKash/Nagad/Card/Unpaid settlement, 15th-to-14th payroll cycles, Bangladeshi Taka (`৳`) lakh-grouped accounting, Asia/Dhaka date boundaries, and print-ready bilingual letterhead paperwork (`Kings Auto Complex` / `কিংস অটো কমপ্লেক্স`).

## Operating Context

- **Environment:** Busy automotive workshop counter PC (`1366×768` desktop primary) with intermittent or no internet access, plus mobile checking (`390×844`) and A4 portrait office printing.
- **Daily Rituals:** Rapid multi-row memo entry as cars roll out of wash/polish/dent/paint/mechanical bays; collecting partial or full customer dues; logging shop expenses; issuing printable estimates and workshop job cards; reconciling daily cash/bKash/Nagad/Card totals and monthly profit statements.
- **Database Compatibility:** Reads and writes the existing SQLite database schema (`main_sale`, `main_dues`, `main_cost`, `main_stuff`, `main_salary`, `main_service`, `main_item`, `main_stock`, `main_car`, `main_jobcard`, `main_customerrequest`, `main_diagnosis`, `main_issuedemand`, `main_issuedemandengineer`) with `YYYY-MM-DD` date strings and exact decimal math, keeping the original Django app intact as rollback.

## Capabilities and Constraints

- **Full Module Parity (81 features):** Secure per-browser auth & account password management; Executive Dashboard; Multi-row Sale Memo (keyboard-first, 17 vehicle colors + custom, auto service pricing, discount %, Cash/bKash/Nagad/Card/Unpaid, auto-assigned memo ID); Sales Reports (Today, Date Range printable, By Service, All with mobile/reg search, 20/page pagination); Dues ledger (outstanding/pending, partial & full collection with per-payment date tracking and validation); Expenses (multi-row entry, Today, Date Range printable, All searchable, edit/delete); Staff management (with safe deactivate/archive instead of history-destroying cascading delete); Salary payroll (15th-to-14th period live lookup, pay, edit without double-count, search, per-staff report); Services catalog; Parts/Items catalog & Stock Buy/Sell movements (with live qty lookup, working sell deduction, working search & inline update); Cars directory; Browser-only A4 Estimate/Quotation builder; Persistent A4 Job Card builder/list/view/print (3 tables + Enter-to-add-row); Reports Hub; Monthly Profit Statement (daily ledger, profit = sales + dues received − expenses − salaries, today's breakdown by payment status, A4 print); Month-to-Month 12-period Statement; permanent redirects for all 73 legacy Django URLs.
- **Confirmed Bug Fixes Approved by Owner:** Prevent memo save from overwriting older customer dues; block cascading deletes of staff/services with history (deactivate instead); apply discounts & partial payments accurately to dues; record due collections per payment date; deduct stock on Sell; compute salary paid status using the selected payroll period and exclude old amount when editing; validate due receive amounts (> 0 and <= remaining); fix stock search/edit crashes; prevent monthly statement redirect loop and isolate per-report date ranges; add confirmation dialogs before deletes; use `Asia/Dhaka` date helper everywhere.
- **Offline Requirement:** Zero runtime CDN dependencies; self-hosted fonts, bundled icons, local images.
- **Formatting:** Currency `৳ 1,23,456.00` (BDT, `en-IN` lakh grouping, tabular numerals); dates formatted as `20 Dec 2026` in UI and stored as `YYYY-MM-DD`.
- **Terminology:** UI uses "Staff" and "Expenses" (DB keeps `main_stuff` and `main_cost`).

## Brand Commitments

- **Shop Name:** Kings Auto Complex / কিংস অটো কমপ্লেক্স
- **Location:** (Beside Kolka CNG Pump, Shagorika, P.C Road, Chattogram.)
- **Existing Brand Assets:** `kingsapp/static/logo.jpg`, `kingsapp/static/logo1.jpg`, `kingsapp/static/logo_zoom.jpg` (crown-and-wrench emblem), `kingsapp/static/sign.jpg` (black letterhead banner with yellow car silhouette and English + Bangla shop name — required on printed documents).
- **Explicit Visual Anchor:** Brand-led black, gold/yellow, and steel palette derived from the logo; light workspace for long counter data-entry shifts with intentional dark mode toggle; black-on-white A4 printouts.

## Evidence on Hand

- Real database copy (`data/db.work.sqlite3`, git-ignored) and anonymized test fixture (`golden/anon/db.anon.sqlite3`) with many sales across many memos (Apr 2024–Dec 2026), many expenses, many salary payments, 38 staff records, 26 services, 20 stock rows, and 17 dues.
- 47 read-side and 11 write-side golden-master JSON fixtures in `golden/anon/`.
- Legacy app screenshots in `docs/screenshots/before/`.
- Note: Real shop data contains private customer phone numbers and staff NIDs; never commit `.sqlite3`, `.env`, backups, or real-data screenshots.

## Product Principles

1. **Counter Velocity Above All:** High-frequency workflows (sale memos, expense entry, due collection) work effortlessly from the keyboard with instant feedback and zero unnecessary modal interruptions.
2. **Absolute Financial Integrity:** Every Taka is calculated with exact decimal arithmetic, validated on the server, protected against accidental deletion, and traceable across statements.
3. **Bespoke Workshop Craft:** Every screen shares one cohesive automotive-atelier design grammar—dense, calm, high-contrast, and scannable—never generic template chrome.
4. **Dealership-Grade Paperwork:** Printed A4 estimates, job cards, and financial statements preserve every required field and letterhead detail with crisp print typography.
5. **Offline Resilience & Safe Cutover:** Zero external runtime requests, instant local execution via `npm run dev` or `kingsauto.bat`, and non-destructive SQLite compatibility with the legacy Django app.

## Accessibility & Inclusion

- WCAG 2.2 AA contrast (including darkened gold for light-ground text, or high-contrast dark ink on gold fills).
- Full keyboard navigation across navigation, tables, dynamic sale memo rows, and job card tables (Enter adds row; clear focus rings; `aria-live` total announcements).
- Respect `prefers-reduced-motion`; eliminate hover-only menus.
- Bilingual glyph support for `৳` (U+09F3) and Bangla letterhead/shop text (`কিংস অটো কমপ্লেক্স`).
