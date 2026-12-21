# Kings Auto Complex

The shop's counter app: sale memos, dues, job cards, estimates, expenses, salaries, stock and statements.

- `web/`: the app (Next.js 16, TypeScript). It uses the same tables as the old app and adds only `app_*` tables.
- `kingsapp/`: the old Django app, kept as the way back.
- `docs/`: decisions, known issues, the feature list, and how to switch the shop over ([docs/CUTOVER.md](docs/CUTOVER.md)).

It runs in one of two ways, chosen in `web/.env.local` (see `web/.env.example`):

| | On the shop PC | Online |
|---|---|---|
| Where the data is | one SQLite file, `DATABASE_PATH` | a Turso database, `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` |
| Opens at | http://127.0.0.1:3000, on that PC only | its Vercel address, from anywhere |
| Internet | not needed | always needed |

If `TURSO_DATABASE_URL` is set, it wins.

## Every day
- **Start on the shop PC:** double-click `kingsauto.bat`. Keep its window open while the shop is working.
- **Back up:** double-click `backup.bat`. It copies whichever database the app uses (online ones are named `online-…`), checks the copy, and says which day's sales it reaches. Keep a copy off this PC too, because a backup on the same disk is lost with the disk.

## Put it online (Vercel and Turso)
1. **Create the database** on turso.tech. Choose the Mumbai region (`aws-ap-south-1`), the nearest to Chattogram.
2. **Upload the shop's data.** Put its URL and token in `web/.env.local`, then in `web/`:
   ```
   npm run turso:upload      # copies kingsapp/db.sqlite3 and checks every table; it never changes the file
   npm run owner:create      # the username and password for signing in, 12 characters or more
   ```
   Read the line "the latest sale is dated …". An old copy uploads just as happily as today's.
3. **Deploy.** In Vercel, import the repository with `web` as the root directory. Add the same two variables under Environment Variables, and leave "Automatically expose System Environment Variables" on: that is how the app knows it is online. (If the site only says "Open this app at http://127.0.0.1:3000", that setting is off.)
4. **Move Vercel next to the database.** Functions run in Washington by default, and every click would cross the world twice. Set Settings → Functions → Function Regions to Mumbai (`bom1`), then redeploy.

Anyone can reach the login page of an online app, so use a long password that isn't used anywhere else. After 8 wrong tries, that visitor has to wait 15 minutes.

## Owner password
Change it in the app under Account; every other browser is signed out. If it's forgotten, run `npm run owner:create` in `web/` and enter the same username.

## Restore a backup
- **On the shop PC:** close the `kingsauto.bat` window, rename the current database file (for example to `db-broken.sqlite3`), copy the backup into its place under the original name, and start again.
- **Online:** in `web/`, run `npm run turso:upload -- --file ../backups/online-<date>.sqlite3 --force`. This replaces everything that is online, so make a fresh backup first.

Online backups hold the shop's data but no logins. Online, your login keeps working after a restore; to use one on a PC, run `npm run owner:create` first.

## Update after a code change
- **On the shop PC:** in `web/`, run `npm ci` and `npm run build`, then restart `kingsauto.bat`.
- **Online:** Vercel builds each push to `main` by itself.

## Development
Needs Node.js 24. The tests also need the `golden` folder, which isn't in Git because its amounts are the shop's own: copy it from the development PC. Always work on a copy, never the shop's file:

```
cd web
npm run dev                       # http://127.0.0.1:3000
npm test                          # each test runs on a local file and over Turso's protocol
npm run test:e2e                  # builds, then clicks through the app in Edge on an anonymized copy
npm run typecheck && npm run lint
```

Set `E2E_ONLINE=1` to run the browser tests the way the website works, and `SCREENSHOTS=1` to save every page at four widths in `docs/screenshots/after/`. The online tests use a stand-in for Turso (`web/tests/turso-stand-in.ts`), not Turso itself.
