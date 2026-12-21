# Switching the shop to the new app

Do this at a quiet time, such as after closing. It takes about 20 minutes. None of the old tables change, and the old app can always open the data again.

**The live data is `kingsapp\db.sqlite3` on the shop PC.** Any other copy of that file is out of date from the next sale on. Two mistakes lose sales, so check for both:
- **Copying this project over the shop's folder** replaces the live file with an old one.
- **Uploading an old copy** puts the shop online with sales missing.

## A. On the shop PC (works without internet)

### Before the day
1. **Install Node.js 24** on the shop PC (nodejs.org). In a new Command Prompt, `node -v` should show v24.
2. **Copy only these** into the shop PC's existing folder: `web`, `kingsauto.bat` and `backup.bat`. Leave its `kingsapp` folder alone. With `web\node_modules` and `web\.next` included, no internet is needed; without them, the first start downloads and builds the app.
3. **Pick the owner's username and password** (8 characters or more).

### On the day
1. **Close the old app.** Make sure nobody has it open.
2. **Back up:** copy `kingsapp\db.sqlite3` to a USB drive and to `backups\`.
3. **Point the new app at the live file.** In `web\.env.local`, set `DATABASE_PATH=../kingsapp/db.sqlite3` and make sure there is no `TURSO_DATABASE_URL` line.
4. **Create the owner login:** in `web\`, run `npm run owner:create`.
5. **Start it:** double-click `kingsauto.bat` and sign in. The address is now http://127.0.0.1:3000, so change any bookmark.
6. Do the **checks** below.

### Going back
Close the `kingsauto.bat` window and double-click `kingsapp\kingsauto.bat`. The old app opens the same file, with everything entered in the new app.

## B. Online (Vercel and Turso)

### Before the day
1. **Set up Turso and Vercel** as in the [README](../README.md#put-it-online-vercel-and-turso), and try the site with an uploaded copy.
2. **Pick the owner's username and password** (12 characters or more; anyone can reach the login page).

### On the day
1. **Close the old app** on the shop PC. From now on, nothing may be entered in it.
2. **Fetch the live file:** copy the shop PC's `kingsapp\db.sqlite3` into this project's `kingsapp\` folder, and keep another copy in `backups\`.
3. **Upload it:** in `web\`, run `npm run turso:upload -- --force`. It replaces the trial data. Check that "the latest sale is dated" shows the shop's last working day.
4. **Create the owner login:** `npm run owner:create`.
5. **Sign in** at the Vercel address, and do the **checks** below.

### Going back
1. Run `backup.bat`. It saves the online data as `backups\online-<date>.sqlite3`.
2. On the shop PC, rename `kingsapp\db.sqlite3` to keep it, and copy that backup in as `kingsapp\db.sqlite3`.
3. Start `kingsapp\kingsauto.bat`. It warns about unapplied migrations. Ignore that, and don't run the `migrate` command it suggests.

## Checks before opening the shop
- New Sale Memo shows the old app's next memo number.
- Reports → Monthly Statement for last month shows the same totals and profit as the old app's page.
- Dues lists the same unpaid dues.
- Save a one-row test memo, find it in today's sales, then delete it.
- `backup.bat` says it saved and checked a copy.

## What the old app won't show
Discounts, the date of each separate due payment, and staff or services made inactive are stored only by the new app. Nothing is lost: the new app shows them again if you return to it.

## Afterwards
- Keep the old app for 30 days.
- The four dues wiped by the old app in 2025 (dues 608, 774, 775 and 780) need their amounts from a backup made before August 2025, or from the paper memos.
