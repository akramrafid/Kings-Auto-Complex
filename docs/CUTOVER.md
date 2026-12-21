# Switching the shop to the new app

Do this at a quiet time, such as after closing. It takes about 15 minutes. The new app uses the same database file as the old one and changes none of the old tables, so going back is one step.

## Before the day
1. **Install Node.js 24 LTS** on the shop PC (nodejs.org). In a new Command Prompt, `node -v` should show v24.
2. **Copy this folder** to the shop PC, including `web/node_modules` and `web/.next`. Without them, `kingsauto.bat` needs the internet once to install and build.
3. **Pick the owner's username and password** (8 characters or more).

## On the day
1. **Close the old app.** Make sure nobody has it open.
2. **Back up:** copy `kingsapp\db.sqlite3` to a USB drive and to `backups\`.
3. **Point the new app at the live file.** In `web\.env.local`, set `DATABASE_PATH=../kingsapp/db.sqlite3`.
4. **Create the owner login:** in `web\`, run `npm run owner:create`.
5. **Start it:** double-click `kingsauto.bat` and sign in.
6. **Check before opening the shop:**
   - New Sale Memo shows the old app's next memo number.
   - Reports → Monthly Statement for last month shows the same totals and profit as the old app's page.
   - Dues lists the same unpaid dues.
   - Save a one-row test memo, find it in today's sales, then delete it.

## Going back to the old app
1. Close the `kingsauto.bat` window.
2. Double-click `kingsapp\kingsauto.bat`. The old app opens the same file, with every sale, due and expense entered in the new app.

It won't show what only the new app stores: discounts, the date of each separate due payment, and staff or services made inactive. Nothing is lost; the new app shows them again if you return to it.

## Afterwards
- Keep the old app for 30 days.
- The four dues wiped by the old app in 2025 (dues 608, 774, 775 and 780) need their amounts from a backup made before August 2025, or from the paper memos.
