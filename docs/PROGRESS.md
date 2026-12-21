# Progress

**State on 2026-12-21: built and tested; waiting for the owner to switch over.** The live database hasn't been touched. To switch, follow [CUTOVER.md](CUTOVER.md).

| Phase | State |
|---|---|
| 0. Safety net and golden master | Done: 47 report captures and 11 form scenarios from the old app, on anonymized data |
| 1. Design direction | Done: `PRODUCT.md`, `DESIGN.md` |
| 2. Architecture | Done: [DECISIONS.md](DECISIONS.md) |
| 3. Foundation | Done |
| 4. Every module | Done: 81 of 81 features, with evidence in [FEATURE_INVENTORY.md](FEATURE_INVENTORY.md) |
| 5. Extras | Done: dashboard, search, dark mode, phone layout, one-click backup, online mode |
| 6. QA | Done: see below |
| 7. Handover | Runbook, README, changelog and launchers are done. The switch-over itself is the owner's step. |

## Checks on the final build
Run them again with `npm test`, `npm run test:e2e`, `npm run typecheck` and `npm run lint` in `web/`.

| Check | Result |
|---|---|
| Unit and parity tests, on a local file and over Turso's protocol | 206 pass: 101 tests in both modes, plus 4 for uploading, backing up and restoring the online database |
| The same parity tests on a copy of the real data | 94 of 94 pass (47 in each mode) |
| Coverage of `web/src/server` and `web/src/lib` | 88% of statements |
| Browser tests: the counter's work, every page, all 73 old addresses | 62 of 62 pass in both modes |
| Accessibility (axe, WCAG 2.2 AA) | No findings on any page, light or dark |
| Types, lint, production build | Clean |
| Speed | Slowest page (the dashboard) fully loaded in 0.22 s on the development PC, most in under 0.1 s |
| Without internet | No page asks for anything outside the PC |
| Going back to the old app | Works from the shop PC's file and from an online backup |

## Not tested
- **Turso and Vercel themselves.** The online tests use a stand-in for Turso, because the real one needs the owner's account.
- **The shop's own PC and printer.** Printing was checked as A4 PDFs, and speed on the development PC.
- **Speed online.** It depends on where the database and Vercel run; the README says how to put both in Mumbai.

## Open questions for the owner
1. The GitHub repository is public, and its history holds the shop's real amounts (names and phones are fakes). Make it private?
2. Dues 608, 774, 775 and 780 were wiped by the old app in 2025. Their amounts need a backup made before August 2025, or the paper memos.
3. Paying more than a memo's total is still accepted, as in the old app. Should it be refused?
