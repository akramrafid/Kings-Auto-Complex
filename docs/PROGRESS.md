# Progress: Kings Auto Complex rebuild (REDESIGN_PROMPT.md)

## Phase 0: done. Waiting at G1 for the owner.

1. **Git.** Repo and `.gitignore` (database, backups, `data/`, screenshots and `.env` excluded). Baseline commit `85e64fa`.
2. **Backup.**
   - `backups/db-20261220-1634.sqlite3` (integrity ok).
   - Working copy `data/db.work.sqlite3`.
   - `DJANGO_DB_PATH` override in the old settings (default unchanged).
3. **Old app environment.** `.venv` on F: (Python 3.12.6, Django 5.0.3, dateutil, freezegun); `kingsapp/requirements*.txt`; `manage.py check` clean.
4. **Screenshots** in `docs/screenshots/before/` (git-ignored):
   - 36 pages at 1366×768 and at 390×844, plus 6 A4 print PDFs.
   - All taken on the anonymized copy, with "today" frozen at 2026-12-17.
   - The only console message: an invalid "Amount" value on the job card page.
5. **`docs/FEATURE_INVENTORY.md`:** 81 checkable items plus the 73-route table, generated from the old app.
6. **Golden master** (`golden/`, see `golden/README.md`):
   - Anonymized copy built and verified by `tools/golden/anonymize.py`.
   - 47 report captures and 11 form scenarios from `tools/golden/capture.py`; two runs are byte-identical.
   - The `python-reviewer` findings were applied: verify-then-replace, stricter name and phone checks, the color column, a schema allow-list, a fresh browser per capture, and the job card serialized before its delete.
7. **`docs/KNOWN_ISSUES.md`:** 19 audited findings (`ponytail-audit` merged with prompt §4).

## G1: decisions needed from the owner
See the G1 report in the conversation; the questions are also listed in `docs/KNOWN_ISSUES.md`.

## Next after G1
Phase 1, design direction: `/impeccable init` for `PRODUCT.md`, the research, then `/design-shotgun` with three directions, then G2.

## Notes
- `sign.jpg` is the letterhead banner (with the Bangla name), not a signature; the prompt is corrected.
- The statement's 12-month table is computed but never shown; the prompt is corrected.
- `kingsauto.bat` binds 127.0.0.1, so the shared-login bug is reachable only from the shop PC as the app is started today.
- The gstack upgrade (1.106.3 → 1.113.1) was blocked by the permission check and not done; it isn't needed for this work.
- The gstack one-time "proactive suggestions" question is still pending (the default "core" is kept).
- The 4 zeroed dues (608, 774, 775, 780) can only be restored from a backup older than Aug 2025, or from the paper memos.
