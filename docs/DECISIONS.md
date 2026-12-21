# Decisions

The owner asked to complete all phases without stopping at the gates (2026-12-21), so the recommended answers below were applied. Change any of them and the code follows; each one names the place it lives.

The Next.js build in `web/` was started by another coding agent at 01:27 on 2026-12-21. At the owner's choice, this session took it over and continues from what that agent wrote.

## G1: behaviour of the new app (numbers refer to `KNOWN_ISSUES.md`)

| # | Decision | Where |
|---|---|---|
| 1 | A saved memo never rewrites another sale's due. | `web/src/server/sales/index.ts` (`createSaleMemo`) |
| 2 | Staff and services with history can't be deleted; they can be archived instead, which hides them from new memos. | `server/catalog`; table `app_archived_entity` |
| 3 | The memo stores each row's bill total and discount. A due is created whenever net payable − cash is above 0, whatever the status. | `server/sales`; table `app_sale_meta` |
| 4 | Each due collection is its own dated row; statements use those rows. `main_dues` totals are kept in step, so the old app can still be rolled back to. | `server/dues`, `server/reports`; table `app_due_payment` |
| 5 | Selling stock lowers it, and stock can't go below 0. | `server/stock` |
| 6 | Salary "paid" is judged on the salary period being paid; editing a payment doesn't count its old amount. | `server/salary` |
| 7 | "Receive" accepts an amount above 0 and no more than what's owed. | `server/dues` (`collectDuePayment`) |
| 8 | Month-to-month rows are the 12 calendar months (the old "Jan–Feb" ran to 1 Feb), so no day is counted twice. | `server/reports` |
| 9 | "Edit sale" is dropped; it never worked. | — |
| 10 | The 20 stock rows with no item are hidden. | `server/stock` |
| 11 | The job card's Reference By and Diagnosis By stay as blank printed columns, for handwriting. | job card print |
| 12 | No interim patch to the old app: `kingsauto.bat` only listens on the shop PC itself. | — |
| 14 | "Today Profit" on the statement always shows today's profit. The old page showed 0.00 unless the range included today. | `server/reports` |
| 15 | A remembered date range is forgotten after 14 days, as the old app's sessions did. | `server/prefs.ts` |
| 13 | Keep the repo private. Before any push, rewrite its history to drop the earlier anonymized copies. | — |

## G2: design direction
No variants were put to the owner. The direction is the one in `PRODUCT.md` and `web/src/app/globals.css`:
- an obsidian left rail on a warm workspace (`#F5F4F0`);
- hairline-ruled sheets and tabular figures;
- gold plates (`#F0BE28`) for primary actions, with bronze-gold `#7C5600` for gold text;
- payment-status colours, a dark mode, and black-on-white A4 print with the letterhead banner.

## Architecture as built

| Prompt default | As built | Why |
|---|---|---|
| Prisma | Node 24's built-in `node:sqlite` with plain SQL in `web/src/server/*` | No native build on the shop's Windows PC, no ORM writing dates in another format, and every query is visible for parity checks. |
| Decimal | `decimal.js` (`web/src/lib/money.ts`); amounts read as text and stored back as numbers in `main_*` | Exact money math. |
| Better Auth | Owner login on `node:crypto` scrypt, tables `app_user` and `app_session` (HMAC-hashed tokens), and an HTTP-only cookie (`web/src/lib/auth.ts`) | One account on one PC; no auth library or its migrations. |
| Schema changes | Additive `app_*` tables only, created on open (`ensureAppSchema`). No `main_*` table is altered. | The old app runs unchanged on the same file, so rollback is one step. |
| React Hook Form | React state in client forms, with Zod in the server actions | Validation belongs at the server boundary. |
| Charts library | Server-rendered SVG | No client JavaScript for charts. |
