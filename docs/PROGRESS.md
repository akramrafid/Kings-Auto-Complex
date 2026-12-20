# Progress — Kings Auto Complex rebuild (REDESIGN_PROMPT.md)

## Phase 0 — in progress (stopped early: usage limit)

Done:
- Step 1: git repo + .gitignore (database, backups, data/, screenshots, .env excluded). Baseline commit 85e64fa.
- Step 2: backup `backups/db-20261220-1634.sqlite3` (integrity ok); working copy `data/db.work.sqlite3`; `DJANGO_DB_PATH` override in old settings (default unchanged).
- Step 3: `.venv` (Python 3.12.6, Django 5.0.3, dateutil, freezegun) on F:; `kingsapp/requirements*.txt`; `manage.py check` clean.
- Step 6: `tools/golden/anonymize.py` -> `golden/anon/db.anon.sqlite3` (verified: no original mobile/NID/address/registration/staff name; counts and money sums identical). `tools/golden/capture.py` -> `golden/anon/{read,write}/*.json` + manifest (47 reads, 11 scenarios, today frozen 2026-12-17). `read/defects.json` confirms §4 items 1, 7, 8, 9.

Next (resume here):
- Scenario `memo_overwrites_old_due` can't run on this data (no sale id 1431): plant a sale with that id in the scenario, or show §4 item 5 with a unit test.
- Step 4: /browse screenshots of every old page (old app on a copy of the anon db) -> docs/screenshots/before/.
- Step 5: docs/FEATURE_INVENTORY.md (§3 + every field/behavior per template).
- Step 7: ponytail-audit + docs/KNOWN_ISSUES.md; python-reviewer agent on tools/golden/*.py.
- G1 report.

Findings for G1 (real data, ids/amounts only):
- Dues 608, 774, 775, 780 were zeroed by §4 item 5 when memos #608/#774/#775/#780 were saved (Aug–Dec 2025); originals are not in the DB — check an older backup or paper memos. Only 3 dues outstanding (1300, 50, 500).
- Data: many sales, many expenses, many salary payments (Apr 2024–Dec 2026); job cards, cars, items unused; 20 stock rows with no item.
- Security review flagged §4 items 1–3 in the baseline commit (pre-existing; owner decides on the interim patch at G1). SECRET_KEY is in local git history — rotate it in any fix.
