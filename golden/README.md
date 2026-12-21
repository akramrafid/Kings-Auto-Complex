# Golden master: what the old app computes

The parity oracle for the Next.js rebuild. **None of the data is in Git:** the names in it are fakes, but every amount and date is the shop's own. To run the tests on another PC, copy the `golden` folder there from the development PC. Every number here was produced by the old Django app's own views, with "today" frozen at **2026-12-17**.

| Path | What it is | In git |
|---|---|---|
| `anon/db.anon.sqlite3` | The shop database with personal data replaced by verified fakes. Amounts, dates and relations are unchanged. | no |
| `anon/read/*.json` | What each report shows, from the page's own context: request, HTTP status and values. | no |
| `anon/read/defects.json` | How the known defects fail (`docs/KNOWN_ISSUES.md`). | no |
| `anon/write/*.json` | Each form scenario, run on a fresh copy: the steps, then every row added, changed or removed at each checkpoint. | no |
| `anon/manifest.json` | "Today", the source's sha256, Django version, row counts. | no |
| `real/` | The same capture run on a copy of the real database, for the final parity check. | **never** |

## Comparing in the new app's tests
- **Money is compared as numbers, never as text.**
  - On the read side, amounts are Decimal strings (`"1500.00"`).
  - On the write side, they are raw database values (`1500`).
  - Parse both into a decimal type and compare the two.
- **Dates are `YYYY-MM-DD` strings on both sides.**
- **A read capture includes a related object** (such as a sale's `service`) only if the old page loaded it. A missing key means "not shown", not "empty".
- **Large deletes are summarized** (`count`, `money_sums`, the first 10 rows) once a table loses more than 25 rows.
- **Where today's behaviour is a defect**, the capture records it as it is. An approved fix changes the matching test deliberately, with a worked example (`REDESIGN_PROMPT.md` §4).

## Regenerating
Run from the repo root, with the old app's venv (`.venv`, Python 3.12, Django 5.0.3):

```
python tools/golden/anonymize.py backups/db-20261220-1634.sqlite3 golden/anon/db.anon.sqlite3
.venv/Scripts/python.exe tools/golden/capture.py golden/anon/db.anon.sqlite3 golden/anon
.venv/Scripts/python.exe tools/golden/capture.py backups/db-20261220-1634.sqlite3 golden/real
```

- **Use a database the new app hasn't opened.** The anonymizer refuses tables it doesn't know, and the new app adds `app_*` tables.

- **The capture is deterministic:** two runs give byte-identical files.
- **Re-anonymizing changes every fake value** (the key is random each run), so regenerate the captures straight after it.
