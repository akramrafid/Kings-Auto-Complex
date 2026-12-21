# Feature inventory: the old Django app

The parity baseline for the Next.js rebuild (`REDESIGN_PROMPT.md` §3). Tick an item only with evidence: a test name, a golden file, or a screenshot path. **All 81 are ticked; appendix C names the evidence for each.** Old routes are listed for reference; the new routes are in the prompt's §8.

Sources:
- `kingsapp/main/views.py` and the 42 templates.
- `golden/anon/`: the numbers each page shows and the rows each form changes, with "today" frozen at 2026-12-17.
- `docs/screenshots/before/`: every page at 1366×768 and 390×844, plus A4 PDFs of the printable pages. Not in git.

Marks:
- **[fix?]**: wrong today. Keep it as is unless the owner approves a fix (`docs/KNOWN_ISSUES.md`).
- **[fix]**: a crash or security hole that the rebuild fixes by design.
- **[ask]**: intent unclear; the owner decides at G1.

## 1. Sign-in and navigation
- [x] **AUTH-01** Login page (old `/`): brand background image, username and password (both required), Login button.
- [x] **AUTH-02** A correct login opens the sale memo.
- [x] **AUTH-03** A wrong login returns to the login page with no message (the error is set but never shown). [fix?]
- [x] **AUTH-04** LogOut (top right) returns to the login page.
- [x] **NAV-01** Top bar on every page: Menu (Stuff, Service, Item, Stock, Sale, Cost, Salary, Bill, Job Card; opens on hover only), Report, logo and shop name (links to the sale memo), LogOut. Footer: logo and shop name.

## 2. Sale memo (old `/sale/`)
- [x] **SALE-01** Header: Sale Date (defaults to the browser's today), and Memo ID shown as highest memo + 1.
- [x] **SALE-02** Each row has:
  - SL No. (automatic) and Staff (select).
  - Mobile: always starts with `01`, and the prefix can't be deleted.
  - Car Name, and Reg (optional).
  - Color: 17 presets (black, white, red wine, mica blue, blue, sky blue, gray, golden, silver, bronze, pearl white, cheery, red, green, yellow, orange, pink) plus a custom color.
  - Service (select): choosing one sets Total to the service charge.
  - Total, Discount (%), Cash, Due, Status, and X to remove the row.
- [x] **SALE-03** Status defaults to **Unpaid**.
  - Choosing Cash, bKash, Nagad or Card sets Cash = Total − Discount% and Due = 0.
  - Choosing Unpaid sets Cash = 0 and Due = Total − Discount%.
- [x] **SALE-04** Typing in Cash sets Due = Total − Cash, ignoring the discount. [fix?]
- [x] **SALE-05** Grand Total = the sum of every row's Cash, updated live.
- [x] **SALE-06** Add Row; removing a row renumbers the rest.
- [x] **SALE-07** A warning appears on leaving the page with unsaved changes.
- [x] **SALE-08** Before saving:
  - Every row field except Reg must be filled, and Grand Total must not be empty. Empty fields are outlined red.
  - Then the dialog "Are you sure you want to submit the form?".
- [x] **SALE-09** On save, the memo number is assigned again as highest + 1. It can differ from the number shown if another memo was saved in the meantime.
- [x] **SALE-10** One sale record per row: date, memo number, staff, mobile, car, color, registration, service, amount paid (Cash) and status. Total and discount are not stored. Evidence: `golden/anon/write/memo_mixed.json`.
- [x] **SALE-11** Each Unpaid row also creates a due: amount = Total − Cash (before discount), received 0, dated the sale date.
- [x] **SALE-12** Then the due of the old sale whose *id* equals the new *memo number* is overwritten with this memo's total shortfall. [fix?] Evidence: `golden/anon/write/memo_overwrites_old_due.json`.
- [x] **SALE-13** After saving, today's sales list opens.

## 3. Sales reports
- [x] **SREP-01** Today (old `/sales-list/`):
  - Columns: Memo, Sale, Date, Mobile, Car, Color, Registration, Service, Total, Payment Status, Actions (delete).
  - Newest memo first, 20 per page, page box + Go.
- [x] **SREP-02** All sales (old `/sales-list-all/`): the same table, with search by mobile and by registration ("contains"; they can be combined).
- [x] **SREP-03** Date range (old `/sales-list-previous/`):
  - Start and end: default 1st of this month to today, remembered.
  - The range total.
  - Columns: Memo, Sale ID, Date, Service, Stuff, Total, Actions.
  - 20 per page, print layout.
- [x] **SREP-04** By service (old `/sales-list-month/`): for the range, one table per service of date and day total, with a service total, a grand total and the month name. All the tables share one page number. [fix?]
- [x] **SREP-05** Delete a sale: one click, no confirmation, back to the same page. Its due is deleted with it.

## 4. Dues
- [x] **DUE-01** Outstanding (old `/dues-list/`): dues whose total is more than received.
  - Columns: Memo ID, Due ID, Mobile Number, Car, Due Total, Due Received, and Receive (an amount box and a button).
  - Search matches the mobile or the car name.
- [x] **DUE-02** Pending (old `/dues-list-pending/`): dues with total > 0 and received < total, in the same table.
- [x] **DUE-03** Receive adds the amount to the received total and sets the received date to today. Partial amounts are allowed. There are no checks: an over-payment or a negative amount is accepted, and an empty box crashes. [fix?]
- [x] **DUE-04** Statements count a due's whole received total on its latest received date. [fix?]

## 5. Expenses ("Cost")
- [x] **EXP-01** Add (old `/cost/`): date (required), and rows of name (optional) and amount (required). Add Row, remove, live total, unsaved-changes warning, confirmation before saving.
- [x] **EXP-02** One expense per row (a blank name is allowed). Then today's expenses open.
- [x] **EXP-03** Today (old `/costs-list-day/`): Cost ID, Date, Name, Total, Actions (edit, delete); today's total; newest first; 20 per page.
- [x] **EXP-04** Date range (old `/costs-list-month/`): start and end (default 1st of this month to today, remembered); the total; the same columns; 20 per page; print layout.
- [x] **EXP-05** All (old `/costs-list/`): search by name, the same columns, newest first, 20 per page.
- [x] **EXP-06** Edit the name and amount (not the date), then back to today's list. Delete: one click, back to the same page.

## 6. Staff ("Stuff")
- [x] **STAFF-01** Add (old `/stuff/`): join date, name (required), father's name, NID, monthly salary (required), duty days (default 30), mobile, address (required).
- [x] **STAFF-02** List (old `/stuff-list/`): ID, Joining, Name, Father's Name, NID, Salary, Duty days, Mobile, Address, Actions (edit, delete).
- [x] **STAFF-03** Edit every field.
- [x] **STAFF-04** Delete: one click. It also deletes that person's sales, dues and salary payments. [fix?]
- [x] **STAFF-05** Some staff records are workshop sections (Wash, Paint, Polish, Dent, Mechanical), not people. [ask]

## 7. Salary
- [x] **SAL-01** Pay (old `/salary/`): staff, period start and end, salary date and amount.
  - It shows Total (monthly salary), Advance (paid in the period) and Remaining, fetched when the staff or period changes.
  - These update live as the amount is typed.
- [x] **SAL-02** Saved paid status: paid if the amount ≥ monthly salary, or if this calendar month's payments plus the amount reach it. [fix?]
- [x] **SAL-03** Payments list (old `/salary-list/`): Salary ID, Date, Stuff, Amount, Status, Actions (edit, delete); search by staff name.
- [x] **SAL-04** Edit: staff, period, salary date and amount, with the same live lookup. Paid status is recomputed from the period's payments, which still include this payment's old amount. [fix?]
- [x] **SAL-05** Overview (old `/salary/view`): a staff list linking to each report.
- [x] **SAL-06** Report (old `/salary_report/<id>/`): period filter (default 15th of this month to 14th of next); Total, Received, Remaining, and Paid Status (received ≥ salary). Evidence: `golden/anon/read/salary_reports.json`.
- [x] **SAL-07** Delete a payment: one click.

## 8. Services
- [x] **SVC-01** Add (name, charge); list (Service ID, Service Name, Service Charge, Actions); edit both fields.
- [x] **SVC-02** Delete: one click. It also deletes every sale of that service, and their dues. [fix?]
- [x] **SVC-03** The charge fills Total in the sale memo.

## 9. Items and stock
- [x] **STOCK-01** Add item (old `/item/`): name, cost and charge. This creates its stock row at quantity 0.
- [x] **STOCK-02** Items list (Item ID, Item Name, Item Cost, Item Charge, Actions); edit; delete (which also removes its stock row).
- [x] **STOCK-03** Stock screen (old `/stock/`): Buy or Sell; the item; its current quantity, shown live; a quantity (default 1); and a total (unit price × quantity, display only).
- [x] **STOCK-04** Buy adds the quantity to the item's stock, creating the row if it's missing. The total isn't recorded as an expense.
- [x] **STOCK-05** Sell changes nothing today. [fix?]
- [x] **STOCK-06** Stock list (old `/stock_list/`): Stock ID, Item Name, Unit Price, Unit Sale, Qty (editable, with Save), Actions (delete). The search box crashes. [fix]
- [x] **STOCK-07** The 20 existing stock rows have no item (left over from an old migration). [ask] Show them, or archive them?

## 10. Cars
- [x] **CAR-01** Add, list (Car ID, Car Name, Car Color, Actions), edit, delete. There's no login check today. [fix]

## 11. Estimate / quotation (old `/bill/`), browser only
- [x] **EST-01** Letterhead banner, "ESTIMATE / QUOTATION", the shop name, and the address line "(Beside Kolka CNG Pump, Shagorika, P.C Road, Chattogram.)".
- [x] **EST-02** Ref, Date (defaults to today), Estimate No.
  - Customer: name, address, phone.
  - Vehicle: chassis no., vehicle name, model year, model, engine no., vehicle reg.
- [x] **EST-03** Line items: SL, Description, Service, Qty, Taka, Delete. The total updates live.
- [x] **EST-04** Engineer name, service advisor, mobile no., estimate created by, technician, ref. job no., ref. est. #, mileage (km), remarks. Text areas grow as you type.
- [x] **EST-05** A4 print layout. Nothing is saved.

## 12. Job card
- [x] **JOB-01** New (old `/job-card/`):
  - Order no. prefilled as highest + 1 (editable).
  - Date set to today automatically (hidden).
  - The same customer and vehicle block as the estimate.
- [x] **JOB-02** Requests table: SL, "customer request as per own words", category and labor charge, with a running total. Enter in a labor-charge box adds a row, and rows can be deleted.
- [x] **JOB-03** Diagnosis table ("after diagnosis and inspection"): SL and diagnosis are saved. The Reference By and Diagnosis By columns have no inputs and aren't saved. [ask] Are they meant to be filled in by hand on the printout?
- [x] **JOB-04** Materials table: description, quantity, price, requisition description, requisition qty, and signature (a typed name).
- [x] **JOB-05** Engineer and technician names; Submit; A4 print layout.
- [x] **JOB-06** It's saved as the job card plus its requests, diagnoses, materials, and one engineer/technician record. Then the list opens. Evidence: `golden/anon/write/jobcard.json`.
- [x] **JOB-07** List: Order ID, Date, Customer Name, Customer Phone, Actions (view, delete). Search by order no. or customer name.
- [x] **JOB-08** View: the saved card as a printable page with its total.
- [x] **JOB-09** Delete: one click; it removes all the card's rows.

## 13. Reports and statements
- [x] **RPT-01** Reports hub (old `/reports/`): Sale and Cost buttons, and links to all 17 lists and statements.
- [x] **STMT-01** Monthly statement (old `/monthly-statement/`):
  - Date range: default the last full month, remembered.
  - Per day: Sale Total, Cost Total, Salary Total, Due Received Total.
  - A Grand Total row.
  - Evidence: `golden/anon/read/monthly_statement_*.json`.
- [x] **STMT-02** Monthly Profit = sales + dues received − expenses − salaries. Also Today Profit, for today's date.
- [x] **STMT-03** Today's sales by status: Unpaid (Without Due), Cash, Bkash, Card, Nagad.
- [x] **STMT-04** A4 print layout with the letterhead banner.
- [x] **STMT-05** Month-to-month (old `/month-to-month-statement/`):
  - Rows Jan–Feb through Dec–Jan, with Period, Start Date, End Date, Set Date Range and Profit.
  - Each row's range is editable and remembered. There's a grand profit.
  - By default a row runs from the 1st of its first month to the 1st of the next, both included, so neighbouring rows share a day. [ask]
  - Evidence: `golden/anon/read/month_to_month.json`.

## 14. Shared behaviour
- [x] **X-01** Sales and expense lists page by 20, with a page-number box and Go.
- [x] **X-02** Date ranges are remembered between visits. Today one memory is shared by four reports; the new app keeps one per report.
- [x] **X-03** Deleting a sale or an expense returns you to the page you were on. Other deletes return to their list.
- [x] **X-04** Numbers show two decimals and no separators (e.g. 123456.00), and dates look like "Nov. 1, 2026". The new formats are set in the prompt's §0.
- [x] **X-05** "Today" means the shop PC's date.

## 15. Printable pages
A4 PDFs of the old print layouts are in `docs/screenshots/before/print/`: the estimate, a new job card, the monthly statement, month-to-month, sales by date range, and expenses by date range.

## Appendix A. Data facts (real database, as of 2026-12-17)
- many sales (Apr 2024 to Dec 2026) in many memos; many expenses; many salary payments; 38 staff; 26 services.
- 17 dues, of which 3 are outstanding (some amount in total).
- 20 stock rows with no item. No job cards, cars or items.
- Money is stored in whole Taka, and dates as `YYYY-MM-DD` text.
- Mobile is just "01" (not entered) on nearly all of many sales.
- Payment status: mostly cash.

## Appendix B. Routes (generated from the old app)
"Login check: **no**" means anyone who can reach the PC can open the page.

| # | Old path | URL name | View | Login check | Renders |
|---|---|---|---|---|---|
| 1 | `/` | `index` | `index` | logs everyone out | base.html |
| 2 | `/check_login` | `check_login` | `check_login` | yes | redirect |
| 3 | `/service/` | `service` | `service` | yes | create-service.html |
| 4 | `/create_service/` | `create_service` | `create_service` | yes | redirect |
| 5 | `/service-list/` | `service_list` | `service_list` | yes | service_list.html |
| 6 | `/edit-service/<int:service_id>/` | `edit_service` | `edit_service` | yes | edit-service.html |
| 7 | `/delete-service/<int:service_id>/` | `delete_service` | `delete_service` | yes | redirect |
| 8 | `/update-service/<int:service_id>/` | `update_service` | `update_service` | yes | redirect |
| 9 | `/item/` | `item` | `item` | yes | create-item.html |
| 10 | `/create_item/` | `create_item` | `create_item` | yes | redirect |
| 11 | `/item-list/` | `item_list` | `item_list` | yes | item_list.html |
| 12 | `/edit-item/<int:item_id>/` | `edit_item` | `edit_item` | yes | edit-item.html |
| 13 | `/delete-item/<int:item_id>/` | `delete_item` | `delete_item` | yes | redirect |
| 14 | `/update-item/<int:item_id>/` | `update_item` | `update_item` | yes | redirect |
| 15 | `/get-item-qty/` | `get_item_qty` | `get_item_qty` | **no** | JSON |
| 16 | `/sell-item/` | `sell_item` | `sell_item` | yes | redirect |
| 17 | `/car/` | `car` | `car` | **no** | create-car.html |
| 18 | `/create_car/` | `create_car` | `create_car` | **no** | redirect |
| 19 | `/car-list/` | `car_list` | `car_list` | **no** | car_list.html |
| 20 | `/edit-car/<int:car_id>/` | `edit_car` | `edit_car` | **no** | edit-car.html |
| 21 | `/delete-car/<int:car_id>/` | `delete_car` | `delete_car` | **no** | redirect |
| 22 | `/update-car/<int:car_id>/` | `update_car` | `update_car` | **no** | redirect |
| 23 | `/stuff/` | `stuff` | `stuff` | yes | create-stuff.html |
| 24 | `/create_stuff/` | `create_stuff` | `create_stuff` | yes | redirect |
| 25 | `/stuff-list/` | `stuff_list` | `stuff_list` | yes | stuff_list.html |
| 26 | `/edit-stuff/<int:stuff_id>/` | `edit_stuff` | `edit_stuff` | yes | edit-stuff.html |
| 27 | `/delete-stuff/<int:stuff_id>/` | `delete_stuff` | `delete_stuff` | yes | redirect |
| 28 | `/update-stuff/<int:stuff_id>/` | `update_stuff` | `update_stuff` | yes | redirect |
| 29 | `/sale/` | `sale` | `sale` | yes | sale.html |
| 30 | `/create_sale/` | `create_sale` | `create_sale` | yes | redirect |
| 31 | `/sales-list/` | `sales_list` | `sales_list` | yes | sales-list.html |
| 32 | `/sales-list-month/` | `sales_list_month` | `sales_list_month` | yes | sales-list-month.html |
| 33 | `/sales-list-previous/` | `sales_list_previous` | `sales_list_previous` | yes | sales-list-previous.html |
| 34 | `/sales-list-all/` | `sales_list_all` | `sales_list_all` | yes | sales-list.html |
| 35 | `/dues-list/` | `dues_list` | `dues_list` | yes | dues-list.html |
| 36 | `/dues-list-pending/` | `dues_list_pending` | `dues_list_pending` | yes | dues-list.html |
| 37 | `/edit-sale/<int:sale_id>/` | `edit_sale` | `edit_sale` | **no** | crashes (stub) |
| 38 | `/delete-sale/<int:sale_id>/` | `delete_sale` | `delete_sale` | yes | redirect |
| 39 | `/update_due/<int:due_id>/` | `update_due` | `update_due` | yes | redirect |
| 40 | `/cost/` | `cost` | `cost` | yes | cost.html |
| 41 | `/create_cost/` | `create_cost` | `create_cost` | yes | redirect |
| 42 | `/costs-list/` | `costs_list` | `costs_list` | yes | costs-list.html |
| 43 | `/costs-list-day/` | `costs_list_day` | `costs_list_day` | yes | costs-list-day.html |
| 44 | `/costs-list-month/` | `costs_list_month` | `costs_list_month` | yes | costs-list-month.html |
| 45 | `/edit-cost/<int:cost_id>/` | `edit_cost` | `edit_cost` | yes | edit-cost.html |
| 46 | `/delete-cost/<int:cost_id>/` | `delete_cost` | `delete_cost` | yes | redirect |
| 47 | `/update-cost/<int:cost_id>/` | `update_cost` | `update_cost` | yes | redirect |
| 48 | `/salary/` | `salary` | `salary` | yes | salary.html |
| 49 | `/salary/view` | `salary_view` | `salary_view` | yes | salary-view.html |
| 50 | `/salary_report/<int:stuff_id>/` | `salary_report` | `salary_report` | yes | salary-report.html |
| 51 | `/create_salary/` | `create_salary` | `create_salary` | yes | redirect |
| 52 | `/getSalaryInfo/<int:stuff_id>` | `salary_info` | `getSalaryInfo` | yes | JSON |
| 53 | `/salary-list/` | `salary_list` | `salaries_list` | yes | salary-list.html |
| 54 | `/edit-salary/<int:salary_id>/` | `edit_salary` | `edit_salary` | yes | edit-salary.html |
| 55 | `/delete-salary/<int:salary_id>/` | `delete_salary` | `delete_salary` | yes | redirect |
| 56 | `/update-salary/<int:salary_id>/` | `update_salary` | `update_salary` | yes | edit-salary.html |
| 57 | `/stock/` | `stock` | `stock` | yes | create-stock.html |
| 58 | `/create_stock/` | `create_stock` | `create_stock` | yes | redirect |
| 59 | `/stock_list/` | `stock_list` | `stock_list` | yes | stock_list.html |
| 60 | `/edit_stock/<int:stock_id>/` | `edit_stock` | `edit_stock` | yes | edit-stock.html |
| 61 | `/delete_stock/<int:stock_id>/` | `delete_stock` | `delete_stock` | yes | redirect |
| 62 | `/update_stock/<int:stock_id>/` | `update_stock` | `update_stock` | yes | redirect |
| 63 | `/search_stock/` | `search_stock` | `search_stock` | yes | stock_list.html |
| 64 | `/bill/` | `bill` | `bill` | yes | bill.html |
| 65 | `/job-card/` | `job_card` | `job_card` | yes | jobcard.html |
| 66 | `/create_jobcard/` | `create_jobcard` | `create_jobcard` | yes | redirect |
| 67 | `/jobcard_list/` | `jobcard_list` | `jobcard_list` | yes | jobcard_list.html |
| 68 | `/view_jobcard/<int:order_id>` | `view_jobcard` | `view_jobcard` | yes | jobcard_view.html |
| 69 | `/search_jobcard/` | `search_jobcard` | `search_jobcard` | yes | jobcard_list.html |
| 70 | `/delete_jobcard/<int:order_id>` | `delete_jobcard` | `delete_jobcard` | yes | redirect |
| 71 | `/monthly-statement/` | `monthly_statement` | `monthly_statement` | yes | monthly-statement.html |
| 72 | `/month-to-month-statement/` | `month_to_month_statement` | `month_to_month_statement` | **no** | month-to-month-statement.html |
| 73 | `/reports/` | `reports` | `reports` | yes | report.html |

## Appendix C. What the new app does, and the evidence
"Same" means the same as the old app. Every test below runs twice: on a local file, as on the shop PC, and over Turso's protocol, as on the website.

| Code | Where |
|---|---|
| G | `web/tests/golden-parity.test.ts`: the old app's own numbers and saved rows. It also passes on a copy of the real data. |
| P, S, A, M | `web/tests/parity.test.ts`, `server.test.ts`, `auth.test.ts`, `mobile.test.ts` |
| O | `web/tests/online.test.ts`: uploading, using and backing up the online database |
| C, W, L | `web/e2e/journeys-counter.spec.ts`, `journeys-workshop.spec.ts`, `login.spec.ts`: a real browser |
| V | `web/e2e/pages.spec.ts`: the page opens cleanly, meets WCAG 2.2 AA in both themes and fits four widths. Screenshots: `docs/screenshots/after/`, not in git. |
| print PDF | `docs/screenshots/after/print/`, not in git |

| Item | In the new app | Evidence |
|---|---|---|
| AUTH-01 | Same, with the shop's banner | L sign-in page |
| AUTH-02 | Opens the page that was asked for, or the dashboard | L "signing in opens the page…" |
| AUTH-03 | Says "Invalid username or password" | L "a wrong password says so…" |
| AUTH-04 | Same, and the session really ends | L, A "keeps the session in a cookie…" |
| NAV-01 | A side rail with every section; a drawer on phones | W "the menu opens and closes on a phone", V |
| SALE-01 | Same | C both memo tests, G "numbers the next memo…" |
| SALE-02 | Same; a mobile can be typed whole or after the 01 (decision 16) | C both memo tests, M |
| SALE-03 | Same | C "a memo typed only on the keyboard…" |
| SALE-04 | Fixed: the due counts the discount | C "a memo refuses gaps…", P "Fix #1 & #3" |
| SALE-05 | Same, and shown again before saving | C both memo tests |
| SALE-06 | Same; a new row copies the car above it (decision 17) | C both memo tests |
| SALE-07 | Same, also for links inside the app | W "leaving a half-typed memo asks first" |
| SALE-08 | Same | C "a memo refuses gaps…" |
| SALE-09 | Same; two memos saved at once get their own numbers | O "saves a long memo…" |
| SALE-10 | Same rows; total and discount are stored beside them | G "sale memo…", P "Fix #1 & #3" |
| SALE-11 | A due is the net total minus what was paid, whatever the status (decision 3) | G "sale memo…", P "Fix #1 & #3" |
| SALE-12 | Fixed: no other due is touched (decision 1) | P "Fix #1 & #3" |
| SALE-13 | Same | C both memo tests |
| SREP-01 | Same | G `sales_today`, C |
| SREP-02 | Same | G `sales_all_*`, `sales_search_*`, C |
| SREP-03 | Same; Print prints every row (decision 19) | G `sales_range_*`, W "a date range prints every row…" |
| SREP-04 | Same totals, all on one page | G `sales_by_service_*` |
| SREP-05 | Same, but asks first | C "a due can't be collected twice over…", G "deleting a sale…" |
| DUE-01 | Same | G `dues`, C |
| DUE-02 | Same | G `dues_pending`, V |
| DUE-03 | Same, but refuses more than is owed (decision 7) | C "a due can't be collected twice over…", P "Fix #4 & #13" |
| DUE-04 | Each payment counts on its own date (decision 4) | P "Fix #4 & #13", S "takes a deleted sale's due payments out…" |
| EXP-01 | Same | C "expenses add up…", G "expenses" |
| EXP-02 | Same | C "expenses add up…", G "expenses" |
| EXP-03 | Same | G `costs_today`, C "expenses add up…" |
| EXP-04 | Same; Print prints every row (decision 19) | G `costs_range_*`, W "a date range…" |
| EXP-05 | Same | G `costs_all_p1`, `costs_search` |
| EXP-06 | Same, but a delete asks first | C "expenses add up…", S "edits and deletes an expense…" |
| STAFF-01 | Same | W "services, staff and cars…", G "services, staff and cars" |
| STAFF-02 | Same | G "catalog lists match…" |
| STAFF-03 | Same | S "reads and edits one staff member…" |
| STAFF-04 | Refused for anyone with history; deactivate instead (decision 2) | P "Fix #2" |
| STAFF-05 | Unchanged: the sections stay in the staff list | G "catalog lists match…" |
| SAL-01 | Same | C "a part-paid salary…", G "salary lookup…" |
| SAL-02 | Judged on the salary period (decision 6) | P "Fix #9 & #10", G "salary payment…" |
| SAL-03 | Same | G `salary_list`, `salary_search` |
| SAL-04 | Same, without counting the old amount (decision 6) | P "Fix #9 & #10" |
| SAL-05 | Same | G "salary reports…", V |
| SAL-06 | Same | G "salary reports: all 494…" |
| SAL-07 | Same, but asks first | S "gives the money back…" |
| SVC-01 | Same | W "services, staff and cars…", G "catalog lists match…" |
| SVC-02 | Refused for a service with sales; deactivate instead (decision 2) | W "services, staff and cars…", P "Fix #2" |
| SVC-03 | Same | C both memo tests |
| STOCK-01 | Same | W "stock goes up when bought…", G "items and stock…" |
| STOCK-02 | Same, but a delete asks first | G "items and stock…", V |
| STOCK-03 | Same | W "stock goes up when bought…" |
| STOCK-04 | Same | W "stock goes up when bought…", G "items and stock…" |
| STOCK-05 | Fixed: lowers the stock, never below 0 (decision 5) | W "stock goes up when bought…", P "Fix #7 & #8" |
| STOCK-06 | Same; the search works | G "items and stock…", S "shows an item's live quantity…" |
| STOCK-07 | Hidden, with a link to show them (decision 10) | G "catalog lists match…" |
| CAR-01 | Same, behind the sign-in | W "services, staff and cars…", L "nothing is served without a sign-in…" |
| EST-01 | Same | W "an estimate adds up…", V, print PDF |
| EST-02 | Same | W "an estimate adds up…", V |
| EST-03 | Same | W "an estimate adds up…" |
| EST-04 | Same | V, print PDF |
| EST-05 | Same, on one A4 page | W "an estimate adds up…" |
| JOB-01 | Same | W "a job card is saved…", G "numbers the next memo and job card…" |
| JOB-02 | Same | W "a job card is saved…" |
| JOB-03 | Same; the two columns can be typed, or stay blank on paper for handwriting (decision 11) | G "job card with its requests…", print PDF |
| JOB-04 | Same | G "job card with its requests…" |
| JOB-05 | Same | W "a job card is saved…" |
| JOB-06 | Same rows; the saved card opens instead of the list | G "job card with its requests…", W |
| JOB-07 | Same, and finds phone and registration too | G `jobcard_list`, W "a job card is saved…" |
| JOB-08 | Same, on one A4 page | W "a job card is saved…" |
| JOB-09 | Same, but asks first | W "a job card is saved…", S "deletes a job card with all its rows" |
| RPT-01 | Same 17 links, plus cars | V |
| STMT-01 | Same | G all 12 months of 2026 and the default range |
| STMT-02 | Same; Today Profit is always today's (decision 14) | G "monthly_statement_*" |
| STMT-03 | Same | G "monthly_statement_*", S "agrees with the statement…" |
| STMT-04 | Same | print PDF |
| STMT-05 | The 12 calendar months, so no day counts twice (decision 8) | G "month-to-month rows…" |
| X-01 | Same | G `sales_all_p1`, `sales_all_p2`, C |
| X-02 | One memory per report, for 14 days (decision 15) | W "a date range…", S "remembers a report's dates…" |
| X-03 | Same | C "a due can't be collected twice over…" |
| X-04 | ৳ 1,23,456.00 and 17 Dec 2026, as set in the prompt | P "formats Bangladeshi Taka…" |
| X-05 | The date in Dhaka, wherever the server is | P "computes Dhaka dates…" |
