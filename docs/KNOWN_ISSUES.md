# Known issues in the old app (Phase 0 audit)

**What this repo does:** Kings Auto Complex runs its counter on a Django app on the shop PC. Staff record sale memos, dues, expenses, salaries, stock, job cards and estimates, and print profit statements. Everything lives in one SQLite file.

**Load assumed:** one shop PC, with a few staff taking turns. `kingsauto.bat` starts the app on 127.0.0.1, so today only that PC can reach it.

**How this was checked:**
- `views.py` read in full, plus the models, URLs, settings, and every template's forms and scripts.
- The old app driven through its own pages (`golden/anon/`, including `read/defects.json`).
- A read-only audit of the real database. Only ids, dates and amounts are quoted here.

**How to read it:**
- Findings are numbered; use the numbers at G1.
- **Pre-approved:** the new app fixes it by being built correctly (`REDESIGN_PROMPT.md` §4).
- **Owner decides:** it changes numbers, so the new app copies today's behaviour until the owner approves a fix.

## Must fix

1. **Saving a memo can wipe an old customer's due** (`main/views.py:441-446`). Prompt §4 item 5. Owner decides.
   - **What this is:** after saving a memo, the code updates "the due of memo N" with the memo's total shortfall.
   - **Problem:** it looks the due up by *sale id* instead of by memo number, so saving memo #608 rewrote the due of sale #608, an older customer.
     - In the real data, dues 608, 774, 775 and 780 (from May–June 2024) were set to ৳0 when memos #608, #774, #775 and #780 were saved between Aug and Dec 2025.
     - The original amounts are not in the database.
     - Reproduced in `golden/anon/write/memo_overwrites_old_due.json`: a ৳750 due becomes ৳0.
   - **Fix:** drop that step. Each unpaid row keeps its own due. Recover the four amounts from a backup made before Aug 2025, or from the paper memos.
   - **If we skip it:** it can't strike again for years (memo numbers are far below the ids of new sales), but those four dues stay lost.

2. **Deleting a staff member or a service deletes their history** (`main/models.py:56, 58, 77`; the delete links). Prompt §4 item 4. Owner decides.
   - **What this is:** sales and salary payments point at a staff member and a service.
   - **Problem:** those links are set to "delete along with it", and deleting is a plain link with no "are you sure?".
     - In the test copy, deleting the staff member with the *least* history removed 29 salary payments (amount removed) and a sale.
     - Deleting the least-used service removed its 2 sales.
     - Old statements change without warning.
   - **Fix:** block the delete when history exists and offer "deactivate" instead. Ask before every delete.
   - **If we skip it:** one wrong click rewrites months of profit statements.

3. **Dues ignore the discount, and part-paid sales lose the rest** (`main/views.py:393-397, 432-439`; `sale.html`: `handlePaymentStatusChange`, `updateDueAmount`). Owner decides.
   - **What this is:** the memo screen applies the discount, and the server records the due.
   - **Problem:** the server works out due = Total − Cash using the total *before* the discount, and only for rows marked Unpaid.
     - Total ৳1,000 with 10% discount, marked Unpaid: the screen shows a ৳900 due, but ৳1,000 is stored.
     - A row marked bKash with ৳800 of ৳1,000 paid stores no due at all, so the ৳200 is gone.
   - **Fix:** store the discount, work out due = Total − Discount − Cash for every row, and create a due whenever it's above 0.
   - **If we skip it:** customers are asked for the wrong amount, or not asked at all.

4. **Collected dues are reported on the wrong day** (`main/views.py:621-633`, `1513-1514`, `1601-1602`, `1655`). Owner decides.
   - **What this is:** "Receive" adds to a running total and overwrites the received date.
   - **Problem:** statements put the whole running total on the latest date. ৳400 collected on 31 Jan and ৳600 on 2 Feb shows ৳0 in January and ৳1,000 in February.
   - **Fix:** store each collection as its own row, with its own date and amount.
   - **If we skip it:** profit moves between months. (No due has been collected in the real data yet, so no past statement is affected.)

5. **One login switch for the whole app, with the password in the code** (`main/views.py:17-43`, `main/globals.py:1`, the car views at `main/views.py:202-250`, `1661`, `1078`). Prompt §4 item 1. Pre-approved.
   - **What this is:** the app remembers "someone is logged in" in one shared variable.
   - **Problem:**
     - After one login, every browser that reaches the app is logged in, and opening the login page logs everyone out.
     - The username and password are written in `views.py`.
     - The car pages, the month-to-month statement and the item-quantity lookup have no login check at all.
     - Started by `kingsauto.bat`, the app only listens on the shop PC itself, which limits this to people at that PC.
   - **Fix:** in the new app, a session per browser, a login check on every page and action, and a password the owner sets. Patch the old app in the meantime only if it's ever opened to other devices.
   - **If we skip it:** the day it's started on the network, anyone on the shop Wi-Fi can read and delete everything.

6. **The monthly statement can lock itself** (`main/views.py:1488-1505`). Prompt §4 item 9. Pre-approved.
   - **Problem:** a range whose end is on or before its start, including a single day, gets remembered. The page then sends the browser back to itself forever ("too many redirects") until that memory is replaced (`read/defects.json`).
   - **Fix:** keep the range in the page address, and refuse a bad range with a message.
   - **If we skip it:** the statement won't open again until someone clears the browser's data.

7. **"Sell item" does nothing** (`main/views.py:1153-1162`). Prompt §4 item 7. Owner decides.
   - **Problem:** the new quantity is worked out but never saved. Selling 2 of 5 leaves 5 (`write/item_and_stock.json`).
   - **Fix:** save it. Ask the owner whether stock may go below 0.
   - **If we skip it:** stock counts are right only if someone corrects them by hand.

8. **Stock search and stock edit crash** (`main/views.py:1198, 1228-1229`). Prompt §4 item 7. Pre-approved.
   - **Problem:** both still use the old "service" field, so searching the stock list shows an error page (`read/defects.json`).
   - **Fix:** the new app searches and edits by item.

## Should fix

9. **Salary "paid" uses the wrong month** (`main/views.py:810-826`). Owner decides.
   - Example: salary ৳10,000 for the 15 Jan–14 Feb period, with ৳5,000 paid on 20 Jan and ৳5,000 on 5 Feb.
   - The second payment only counts February's payments (৳5,000), so it's marked not paid.
   - **Fix:** use the salary period being paid.

10. **Editing a salary payment counts it twice** (`main/views.py:878-895`). Owner decides.
    - Example: salary ৳10,000 and one payment of ৳10,000 (paid). Edit it to ৳5,000.
    - The check adds the old ৳10,000 and the new ৳5,000, getting ৳15,000, so it still says "paid".
    - **Fix:** leave the edited payment's old amount out of the sum.

11. **Month-to-month rows overlap by a day** (`main/views.py:1706-1715`, `1649-1656`). **Ask the owner.**
    - "Jan–Feb" runs from 1 Jan to 1 Feb and "Feb–Mar" from 1 Feb to 1 Mar, with both ends included, so 1 Feb is counted twice in the grand total.
    - Is "Jan–Feb" meant to be January alone, or two months?

12. **Date ranges leak between four reports** (`main/views.py:474-483, 510-519, 1001-1010, 1488-1495`). Pre-approved.
    - Picking October on the sales report makes the monthly statement show October.
    - **Fix:** one remembered range per report.

13. **"Receive" accepts any amount** (`main/views.py:625-633`). Owner decides.
    - An empty box crashes, and −৳500, or more than is owed, is accepted.
    - **Fix:** require an amount above 0 and no more than what's owed.

14. **No test covers any money rule** (`main/tests.py` is empty).
    - For the rebuild, `golden/anon/` now pins every number and every form's effect. The old app itself stays untested.

15. **The app needs the internet to look right** (`navbar.html`, `footer.html`, `base.html` and most pages). Pre-approved.
    - Bootstrap and jQuery load from CDNs, in up to three versions on one page.
    - With no internet, pages come out unstyled and the menu doesn't open.
    - **Fix:** the new app hosts everything itself.

16. **A wrong password shows nothing** (`base.html` has no message area). Pre-approved.
    - Nobody can tell a typo from a broken app.

17. **The "by service" report pages every service at once** (`main/views.py:543-553`). Pre-approved.
    - Going to page 2 moves every service's table, and a service with only one page shows page 1 again.

## Nice to have

18. **The statement runs 48 database queries for a table nobody sees** (`main/views.py:1588-1623`).
    - The 12-month totals are calculated on every load and never displayed.
    - Drop them, or show them on the new dashboard.

19. **Dead code** (about 225 lines):
    - `main/forms.py` (`SaleForm` is never used).
    - `main/views.py:13-14` and `:998` (unused `current_month`/`current_year`).
    - The `home` view and `home.html` (no route).
    - `edit-sale.html`, a copy of `edit-service.html`, with the `edit_sale` stub (`main/views.py:655-656`) and its route.
    - `edit_stock` (`main/views.py:1195-1202`) with `edit-stock.html`: it crashes and nothing links to it.

**Left out on purpose:**
- **Money stored as `float` in three views:** harmless today, because every amount is whole Taka and Django rounds on save.
- **`TIME_ZONE='UTC'`:** no visible effect, because the code uses the PC's own date.
- **Two counters getting the same memo number:** not possible with one PC.
- **The live app's `SECRET_KEY` is now also in local git history:** rotate it if the old app is ever patched.

**Verdict:** settle 1–4 first. They change money figures, so the owner approves them at G1. Items 5–8 come right by building the new app properly.

**Lean:** −225 lines and −0 dependencies possible.

**Not checked:**
- The Django admin (no models are registered there).
- Job card printing with data (no job cards exist).
- Scripts were read rather than run, except on the sale memo, stock and salary screens.
- The old app with the real database in a browser (screenshots use the anonymized copy).
