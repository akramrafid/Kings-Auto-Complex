"""Make an anonymized copy of the shop database for screenshots and committed test fixtures.

Personal data is replaced with deterministic fakes (the same real value always gets the same
fake within one run, so searches and relations keep working). Amounts, dates, services and
every relation are kept exactly. The key is random per run and never stored, so a fake can't
be traced back to the real value. Free text (car names, expense names, colors) is replaced by
values from fixed generic lists, so no real text, such as a landlord's or supplier's name, can
reach the committed copy. The copy is built and verified in data/scratch (git-ignored) and only
then moved to the output path, so a failed run never leaves real data there.

Usage, from the repo root:
    python tools/golden/anonymize.py data/db.work.sqlite3 golden/anon/db.anon.sqlite3
"""
from __future__ import annotations

import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
TMP = REPO / "data" / "scratch" / "anon.tmp.sqlite3"
KEY = secrets.token_bytes(32)
FIRST = ["Rahim", "Karim", "Jamal", "Kamal", "Selim", "Rafiq", "Habib", "Sohel", "Shakil", "Rasel",
         "Mamun", "Faruk", "Babul", "Jahid", "Nayeem", "Tanvir", "Sabbir", "Arif", "Rubel", "Shahin",
         "Masud", "Liton", "Polash", "Riyad", "Imran", "Sumon", "Biplob", "Rony", "Sakib", "Fahim"]
LAST = ["Hossain", "Uddin", "Ahmed", "Islam", "Rahman", "Mia", "Chowdhury", "Khan", "Alam", "Sarkar"]
AREAS = ["Agrabad", "Halishahar", "Pahartali", "Khulshi", "Panchlaish", "Bayezid", "Chawkbazar", "Patenga"]
REG_LETTERS = ["Ka", "Kha", "Ga", "Gha", "Cha", "Ta", "Tha", "Ba", "Ha"]
CAR_MODELS = ["Axio", "Premio", "Allion", "Corolla", "X Corolla", "Noah", "Voxy", "Esquire", "Hiace", "Probox",
              "Fielder", "Aqua", "Vitz", "Yaris", "Camry", "Mark X", "Harrier", "Prado", "Land Cruiser", "Hilux",
              "Pajero", "Outlander", "Vezel", "Grace", "Civic", "CR-V", "X-Trail", "Sunny", "Swift", "Wagon R"]
EXPENSES = ["Lunch", "Breakfast", "Tea", "Staff lunch", "Guest entertainment", "Diesel", "Petrol", "Octane",
            "CNG", "Generator fuel", "Electric bill", "Water bill", "Internet bill", "Shop rent", "Shampoo",
            "Polish compound", "Paint", "Thinner", "Masking tape", "Sand paper", "Spare parts", "Engine oil",
            "Grease", "Cleaning cloth", "Detergent", "Transport", "Rickshaw fare", "Courier", "Mobile recharge",
            "Stationery", "Tools", "Repair", "Overtime", "Staff advance", "Waste disposal", "Water purchase"]
COLORS = ["black", "white", "red wine", "mica blue", "blue", "sky blue", "gray", "golden", "silver", "bronze",
          "pearl white", "cheery", "red", "green", "yellow", "orange", "pink"]  # the sale form's presets
FREE_TEXT = [("main_sale", "sale_id", "car_name", CAR_MODELS), ("main_sale", "sale_id", "color", COLORS),
             ("main_cost", "cost_id", "cost_name", EXPENSES)]
WORD = re.compile(r"[^\W\d_]{2,}")  # letters in any script (Bangla too), 2 or more
# Tables that would need rules before they can hold data; the run stops if they aren't empty.
MUST_BE_EMPTY = ["main_jobcard", "main_customerrequest", "main_diagnosis", "main_issuedemand",
                 "main_issuedemandengineer", "main_car", "main_item", "auth_user", "django_admin_log"]
# Fail closed: every column of every other main_* table needs a rule here, or the run stops.
#   fake: replaced above and verified; number: integer/real/NULL only; date: NULL or YYYY-MM-DD text;
#   payment: one of PAYMENT; service: one of APPROVED_SERVICES.
NUMBER = ("main_cost.cost_id main_cost.cost_amount main_dues.due_id main_dues.due_total main_dues.due_received "
          "main_dues.memo_id_id main_salary.salary_id main_salary.total main_salary.paid_status "
          "main_salary.stuff_id main_sale.sale_id main_sale.memo_id main_sale.qty main_sale.sale_total "
          "main_sale.service_id main_sale.stuff_id main_service.service_id main_service.service_charge "
          "main_stock.stock_id main_stock.qty main_stock.item_id main_stuff.stuff_id main_stuff.stuff_salary "
          "main_stuff.duty_days").split()
DATE = ("main_cost.cost_date main_dues.due_date main_dues.due_received_date main_salary.salary_date "
        "main_sale.sale_date main_stuff.join_date").split()
FAKE = ("main_sale.customer_name main_sale.car_reg main_sale.car_name main_sale.color main_cost.cost_name "
        "main_stuff.stuff_name main_stuff.stuff_father main_stuff.stuff_nid main_stuff.stuff_address "
        "main_stuff.stuff_mobile").split()
COLUMNS = {**dict.fromkeys(NUMBER, "number"), **dict.fromkeys(DATE, "date"), **dict.fromkeys(FAKE, "fake"),
           "main_sale.payment_status": "payment", "main_service.service_name": "service"}
PAYMENT = ("cash", "bkash", "nagad", "card", "unpaid")
# The shop's catalog, reviewed by hand: no personal names. A new or renamed service stops the run
# until it is reviewed and added here. Its words also mark workshop-section "staff" (Wash, Paint).
APPROVED_SERVICES = [
    "Full Wash (Sedan)", "Full Wash (SUV)", "Half Wash (Sedan)", "Half Wash (SUV)", "Engine Oil Change",
    "Mechanical Service", "Regular Polish (Sedan)", "Regular Polish (SUV)", "Pro-Polish (Sedan)",
    "Pro-Polish (SUV)", "Platinum Package (Sedan)", "Platinum Package (SUV)", "Hybrid Battery Service",
    "Deep Clean Package (Sedan)", "Deep Clean Package (SUV)", "Gold Package (Sedan)", "Gold Package (SUV)",
    "Health Checkup", "Dent & Paint", "Bike Full Wash", "Full Wash & Engine Oil Change (Sedan)",
    "Full Wash & Engine Oil Change (SUV)", "BIKE WASH & POLISH", "PREMIUM POLISH PACKAGE (SEDAN)",
    "PREMIUM POLISH PACKAGE (SUV)", "Full Wash (LARGE SUV)"]
KNOWN_PREFIXES = ("main_", "auth_", "django_", "sqlite_autoindex_", "sqlite_sequence")


def fail(message: str) -> None:
    raise SystemExit(f"anonymize: {message}")


def read_only(path: Path) -> sqlite3.Connection:
    return sqlite3.connect(f"{path.resolve().as_uri()}?mode=ro", uri=True)


def digits(value: str) -> str:
    return re.sub(r"\D", "", value)


def h(value: str, salt: str) -> int:
    return int.from_bytes(hmac.new(KEY, f"{salt}:{value}".encode(), hashlib.sha256).digest()[:8], "big")


def fake_mobile(v: str) -> str:
    return "01" + str(h(v, "mobile") % 10**9).zfill(9)


def fake_digits(v: str) -> str:
    n = len(v) if v.isdigit() else 10
    return str(h(v, "digits") % 10**n).zfill(n)


def fake_address(v: str) -> str:
    n = h(v, "address")
    return f"House {n % 90 + 1}, Road {n // 90 % 20 + 1}, {AREAS[n // 1800 % len(AREAS)]}, Chattogram"


def fake_reg(v: str) -> str:
    n = h(v, "reg")
    return f"Chatta Metro-{REG_LETTERS[n % 9]} {11 + n // 9 % 89}-{n // 801 % 9000 + 1000}"


def all_columns(db: sqlite3.Connection) -> list[tuple[str, str]]:
    """(table, column) for every column of every main_* table, whatever its declared type."""
    tables = [t for (t,) in db.execute("select name from sqlite_master where type='table' and name like 'main_%'")]
    return [(t, c[1]) for t in tables for c in db.execute(f"pragma table_info({t})").fetchall()]


def text_values(db: sqlite3.Connection) -> list[str]:
    """Every value stored as text anywhere in a main_* table (SQLite doesn't enforce declared types)."""
    return [v for t, c in all_columns(db) for (v,) in db.execute(f"select {c} from {t} where typeof({c}) = 'text'")]


def check_schema(db: sqlite3.Connection) -> None:
    for kind, name in db.execute("select type, name from sqlite_master").fetchall():
        if kind in ("view", "trigger"):
            fail(f"unexpected {kind} {name}: add rules for it first")
        if name.startswith("sqlite_stat"):
            db.execute(f"drop table {name}")  # ANALYZE samples can hold real values
        elif not name.startswith(KNOWN_PREFIXES):
            fail(f"unknown table {name}: add rules for it first")
    for table in MUST_BE_EMPTY:
        if db.execute(f"select count(*) from {table}").fetchone()[0]:
            fail(f"{table} has rows: add anonymization rules for it first")
    approved = {s.strip().casefold() for s in APPROVED_SERVICES}
    for table, col in all_columns(db):
        if table in MUST_BE_EMPTY:
            continue
        kind = COLUMNS.get(f"{table}.{col}")
        if kind is None:
            fail(f"{table}.{col} has no rule: add it to COLUMNS")
        bad = {"number": f"typeof({col}) not in ('integer', 'real', 'null')",
               "date": f"coalesce({col}, '') != '' and (typeof({col}) != 'text' "  # blank join dates exist
                       f"or {col} not glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')",
               "payment": f"coalesce({col}, 'unpaid') not in ({','.join(repr(p) for p in PAYMENT)})"}.get(kind)
        if bad and db.execute(f"select count(*) from {table} where {bad}").fetchone()[0]:
            fail(f"{table}.{col} holds values its rule ({kind}) doesn't allow")
        if kind == "service":
            unknown = sum(1 for (v,) in db.execute(f"select {col} from {table}")
                          if (v or "").strip().casefold() not in approved)
            if unknown:
                fail(f"{unknown} service names aren't in APPROVED_SERVICES: review them and add them")


def personal_words(value: str | None, generic: set[str]) -> list[str]:
    return [w for w in WORD.findall(value or "") if w.lower() not in generic]


def anonymize_staff(db: sqlite3.Connection, generic: set[str], first: list[str], last: list[str]) -> None:
    rows = db.execute("select stuff_id, stuff_name, stuff_father, stuff_nid, stuff_address, stuff_mobile "
                      "from main_stuff").fetchall()
    for sid, name, father, nid, address, mobile in rows:
        new = {}
        for col, real in (("stuff_name", name), ("stuff_father", father)):
            if personal_words(real, generic):  # otherwise empty, or a workshop section name like "Wash"
                new[col] = f"{first[h(real, 'first') % len(first)]} {last[h(real, 'last') % len(last)]}"
        if nid:
            new["stuff_nid"] = fake_digits(nid)
        if address:
            new["stuff_address"] = fake_address(address)
        if mobile:
            new["stuff_mobile"] = fake_mobile(mobile)
        if new:
            sets = ", ".join(f"{c} = ?" for c in new)
            db.execute(f"update main_stuff set {sets} where stuff_id = ?", [*new.values(), sid])


def replace_free_text(db: sqlite3.Connection, table: str, pk: str, col: str, pool: list[str]) -> int:
    """Keep a value only if it already is a list entry; map every other value to one."""
    canonical = {v.lower(): v for v in pool}
    changed = 0
    for row_pk, value in db.execute(f"select {pk}, {col} from {table} where coalesce({col}, '') != ''").fetchall():
        new = canonical.get(value.strip().lower()) or pool[h(value, col) % len(pool)]
        if new != value:
            db.execute(f"update {table} set {col} = ? where {pk} = ?", (new, row_pk))
            changed += 1
    return changed


def anonymize(db: sqlite3.Connection, generic: set[str], first: list[str], last: list[str],
              pools: dict[str, list[str]]) -> dict[str, int]:
    db.execute("pragma secure_delete = on")
    check_schema(db)
    anonymize_staff(db, generic, first, last)
    report: dict[str, int] = {}
    for pk, mobile in db.execute("select sale_id, customer_name from main_sale "
                                 "where coalesce(customer_name, '') not in ('', '01')").fetchall():
        db.execute("update main_sale set customer_name = ? where sale_id = ?", (fake_mobile(mobile), pk))
    for pk, reg in db.execute("select sale_id, car_reg from main_sale where coalesce(car_reg, '') != ''").fetchall():
        db.execute("update main_sale set car_reg = ? where sale_id = ?", (fake_reg(reg), pk))
    for table, pk, col, _pool in FREE_TEXT:
        report[f"{table}.{col} replaced"] = replace_free_text(db, table, pk, col, pools[col])
    report["django_session rows removed"] = db.execute("delete from django_session").rowcount
    db.commit()
    db.execute("vacuum")  # drop freed pages that still hold the original text
    return report


def verify(src: sqlite3.Connection, out: Path, generic: set[str], pools: dict[str, list[str]]) -> None:
    with closing(read_only(out)) as db:
        for table, col in (("main_sale", "customer_name"), ("main_sale", "car_reg"), ("main_stuff", "stuff_nid"),
                           ("main_stuff", "stuff_address"), ("main_stuff", "stuff_mobile")):
            originals = {v for (v,) in src.execute(f"select {col} from {table}") if v and v != "01"}
            kept = sum(1 for (v,) in db.execute(f"select distinct {col} from {table}") if v in originals)
            if kept:
                fail(f"{table}.{col}: {kept} original values kept")
        for table, _pk, col, _pool in FREE_TEXT:
            pool = pools[col]
            stray = db.execute(f"select count(*) from {table} where coalesce({col}, '') != '' and {col} not in "
                               f"({','.join('?' * len(pool))})", pool).fetchone()[0]
            if stray:
                fail(f"{table}.{col}: {stray} values are not from the generic list")
        fake = {r[0]: r[1:] for r in db.execute("select stuff_id, stuff_name, stuff_father from main_stuff")}
        for sid, name, father in src.execute("select stuff_id, stuff_name, stuff_father from main_stuff"):
            for real, now in ((name, fake[sid][0]), (father, fake[sid][1])):
                if personal_words(real, generic) and real == now:
                    fail(f"staff {sid}: a personal name was kept")
        ids = {digits(v) for q in ("select customer_name from main_sale", "select car_reg from main_sale",
                                   "select stuff_nid from main_stuff", "select stuff_mobile from main_stuff")
               for (v,) in src.execute(q) if v and len(digits(v)) >= 6}
        raw = out.read_bytes()  # whole file: free pages and every column count
        if any(i.encode() in raw for i in ids):
            fail("an original identifier is still in the file")
        texts = text_values(db)
        if any(i in digits(t) for t in texts for i in ids if len(i) >= 11):
            fail("an original phone number is still in the text, written with spaces or dashes")
        words = {w.lower() for row in src.execute("select stuff_name, stuff_father from main_stuff")
                 for v in row for w in personal_words(v, generic) if len(w) >= 3}
        found = re.compile(r"\b(" + "|".join(map(re.escape, words)) + r")\b", re.IGNORECASE) if words else None
        if found and any(found.search(t) for t in texts):
            fail("a real staff name word is still in the text")
        for table, money in (("main_sale", "sale_total"), ("main_cost", "cost_amount"), ("main_salary", "total"),
                             ("main_dues", "due_total")):
            q = f"select count(*), sum({money}) from {table}"
            if src.execute(q).fetchone() != db.execute(q).fetchone():
                fail(f"{table} counts or sums changed")


def main(src_arg: str, out_arg: str) -> None:
    out = Path(out_arg)
    TMP.parent.mkdir(parents=True, exist_ok=True)
    out.parent.mkdir(parents=True, exist_ok=True)
    with closing(read_only(Path(src_arg))) as src:
        generic = {w.lower() for n in APPROVED_SERVICES for w in WORD.findall(n)}  # reviewed, not from the data
        real = {w.lower() for row in src.execute("select stuff_name, stuff_father from main_stuff")
                for v in row for w in WORD.findall(v or "")}
        first = [w for w in FIRST if w.lower() not in real]  # a fake must never equal a real name word
        last = [w for w in LAST if w.lower() not in real]
        if not first or not last:
            fail("every fake name collides with a real one; extend FIRST/LAST")
        personal = real - generic  # e.g. a car model like "Sunny" is also a common nickname
        pools = {col: [v for v in pool if not {w.lower() for w in WORD.findall(v)} & personal]
                 for _t, _pk, col, pool in FREE_TEXT}
        if not all(pools.values()):
            fail("a generic list collides entirely with real names; extend it")
        for suffix in ("", "-journal", "-wal", "-shm"):
            Path(f"{TMP}{suffix}").unlink(missing_ok=True)
        try:
            with closing(sqlite3.connect(TMP)) as db:
                src.backup(db)  # consistent copy, even with a journal or WAL next to the source
                report = anonymize(db, generic, first, last, pools)
            verify(src, TMP, generic, pools)
        except BaseException:
            TMP.unlink(missing_ok=True)
            raise
    os.replace(TMP, out)
    for k, v in report.items():
        print(f"{k}: {v}")
    print(f"verified, then written to {out}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
