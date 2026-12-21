# Changelog

## 1.0.0 (2026-12-21): the new app

Everything the old app did, on a new and faster screen. All 81 features and all 73 old addresses still work ([docs/FEATURE_INVENTORY.md](docs/FEATURE_INVENTORY.md)). Every report shows the old app's numbers, checked for each month of 2026.

### New
- **Dashboard:** today's sales, dues collected, expenses and profit; this month so far; 12 months of profit; open dues; parts that ran out.
- **Search everything** with Ctrl+K: memos, mobiles, number plates, job cards, staff, services and parts.
- **A memo without the mouse:** type, Tab, Alt+A for the next service, Ctrl+Enter, Enter.
- **Returning customers:** a known mobile number offers the car from the last visit.
- **Dark mode,** and every page works on a phone.
- **One-click backup** (`backup.bat`) that checks its own copy.
- **Can run online** (Vercel and Turso), or on the shop PC without internet.

### Different on purpose
- **Discounts are remembered,** and a due is the net total minus what was paid.
- **Staff and services with history can't be deleted,** because that used to delete their sales too. Make them inactive instead.
- **Every delete asks first.**
- **Each due payment counts on the day it was paid.** The old statement put them all on the last day.
- **Month-to-month uses calendar months.** The old rows shared a day with their neighbour, which counted it twice.
- **Selling a part lowers its stock.** The old screen changed nothing.
- **Amounts look like ৳ 1,23,456.00,** and dates like 17 Dec 2026.

### Fixed
- Saving a memo could wipe an old customer's due. In 2025 it did so to dues 608, 774, 775 and 780.
- Printing a date range now prints all of it.
- A mobile typed in full after pressing Tab came out as a different number.
- If the app is closed or signed out while someone saves, what they typed stays on the page.

### Safer
- Each person signs in on their own browser, with a password only they know. The old app had one fixed password in its code, and one person signing in opened it for everyone.
- After too many wrong passwords there is a 15-minute wait.
- Only signed-in people can open any page.
