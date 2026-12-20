"""Make an anonymized copy of the shop database for screenshots and committed test fixtures.

Personal data is replaced with deterministic fakes (the same real value always gets the same
fake within one run, so searches and relations keep working). Amounts, dates, services and
every relation are kept exactly. The key is random per run and never stored, so a fake can't
be traced back to the real value.

Usage, from the repo root:
    python tools/golden/anonymize.py data/db.work.sqlite3 golden/anon/db.anon.sqlite3
"""
from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import shutil
import sqlite3
import sys
from collections import Counter
from pathlib import Path

KEY = secrets.token_bytes(32)
FIRST = ["Rahim", "Karim", "Jamal", "Kamal", "Selim", "Rafiq", "Habib", "Sohel", "Shakil", "Rasel",
         "Mamun", "Faruk", "Babul", "Jahid", "Nayeem", "Tanvir", "Sabbir", "Arif", "Rubel", "Shahin",
         "Masud", "Liton", "Polash", "Riyad", "Imran", "Sumon", "Biplob", "Rony", "Sakib", "Fahim"]
LAST = ["Hossain", "Uddin", "Ahmed", "Islam", "Rahman", "Mia", "Chowdhury", "Khan", "Alam", "Sarkar"]
AREAS = ["Agrabad", "Halishahar", "Pahartali", "Khulshi", "Panchlaish", "Bayezid", "Chawkbazar", "Patenga"]
REG_LETTERS = ["Ka", "Kha", "Ga", "Gha", "Cha", "Ta", "Tha", "Ba", "Ha"]
KEEP_IF_SEEN = 5  # free text this common is generic ("Lunch", "Axio"); rarer text may identify someone
WORD = re.compile(r"[A-Za-z]{3,}")
PHONE = re.compile(r"01\d{9}")
# Tables that would need rules before they can hold data; the run fails loudly if they aren't empty.
MUST_BE_EMPTY = ["main_jobcard", "main_customerrequest", "main_diagnosis", "main_issuedemand",
                 "main_issuedemandengineer", "auth_user", "django_admin_log"]


def h(value: str, salt: str) -> int:
    return int.from_bytes(hmac.new(KEY, f"{salt}:{value}".encode(), hashlib.sha256).digest()[:8], "big")


def fake_mobile(v: str) -> str:
    return "01" + str(h(v, "mobile") % 10**9).zfill(9)


def fake_digits(v: str) -> str:
    return str(h(v, "digits") % 10 ** len(v)).zfill(len(v)) if v.isdigit() else str(h(v, "digits") % 10**10).zfill(10)


def fake_person(v: str) -> str:
    return f"{FIRST[h(v, 'first') % len(FIRST)]} {LAST[h(v, 'last') % len(LAST)]}"


def fake_address(v: str) -> str:
    n = h(v, "address")
    return f"House {n % 90 + 1}, Road {n // 90 % 20 + 1}, {AREAS[n // 1800 % len(AREAS)]}, Chattogram"


def fake_reg(v: str) -> str:
    n = h(v, "reg")
    return f"Chatta Metro-{REG_LETTERS[n % 9]} {11 + n // 9 % 89}-{n // 801 % 9000 + 1000}"


def generic_words(db: sqlite3.Connection) -> set[str]:
    """Words in service names: some 'staff' rows are workshop sections named by these."""
    return {w.lower() for (name,) in db.execute("select service_name from main_service")
            for w in WORD.findall(name or "")}


def anonymize_staff(db: sqlite3.Connection, generic: set[str]) -> dict[str, str]:
    """Replace staff personal data; return real name word -> fake name word, for free text."""
    word_map: dict[str, str] = {}
    rows = db.execute("select stuff_id, stuff_name, stuff_father, stuff_nid, stuff_address, stuff_mobile "
                      "from main_stuff").fetchall()
    for sid, name, father, nid, address, mobile in rows:
        new = {}
        for col, real in (("stuff_name", name), ("stuff_father", father)):
            personal = [w for w in WORD.findall(real or "") if w.lower() not in generic]
            if not personal:
                continue  # empty, or a section name like "Wash"
            fake = fake_person(real)
            new[col] = fake
            for real_w, fake_w in zip(personal, fake.split() * len(personal)):
                word_map.setdefault(real_w.lower(), fake_w)
        if nid:
            new["stuff_nid"] = fake_digits(nid)
        if address:
            new["stuff_address"] = fake_address(address)
        if mobile:
            new["stuff_mobile"] = fake_mobile(mobile)
        if new:
            sets = ", ".join(f"{c} = ?" for c in new)
            db.execute(f"update main_stuff set {sets} where stuff_id = ?", [*new.values(), sid])
    return word_map


def scrub_free_text(db: sqlite3.Connection, table: str, pk: str, col: str, word_map: dict[str, str]) -> int:
    """Swap staff names inside the text, then replace rare values with common ones."""
    pattern = re.compile(r"\b(" + "|".join(map(re.escape, sorted(word_map, key=len, reverse=True))) + r")\b",
                         re.IGNORECASE) if word_map else None
    rows = db.execute(f"select {pk}, {col} from {table} where coalesce({col}, '') != ''").fetchall()
    swapped = {r[0]: pattern.sub(lambda m: word_map[m.group(0).lower()], r[1]) if pattern else r[1] for r in rows}
    counts = Counter(swapped.values())
    common = sorted(v for v, k in counts.items() if k >= KEEP_IF_SEEN and not PHONE.search(v))
    if not common:
        raise SystemExit(f"{table}.{col}: no value is common enough to keep; add a rule")
    changed = 0
    for row_pk, original in rows:
        value = swapped[row_pk]
        if counts[value] < KEEP_IF_SEEN or PHONE.search(value):
            value = common[h(value, col) % len(common)]
        if value != original:
            db.execute(f"update {table} set {col} = ? where {pk} = ?", (value, row_pk))
            changed += 1
    return changed


def sensitive_values(src: sqlite3.Connection) -> tuple[dict[tuple[str, str], set[str]], set[str], set[str]]:
    """Original values per column, identifiers with 6+ digits, and personal name words."""
    by_col = {("main_sale", "customer_name"): {v for (v,) in src.execute("select customer_name from main_sale")
                                               if v and v != "01"},
              ("main_sale", "car_reg"): {v for (v,) in src.execute("select car_reg from main_sale") if v}}
    for col in ("stuff_nid", "stuff_address", "stuff_mobile"):
        by_col[("main_stuff", col)] = {v for (v,) in src.execute(f"select {col} from main_stuff") if v}
    # Staff sometimes typed plain words ("white") into these boxes; real identifiers carry digits.
    digit_ids = {v for vals in by_col.values() for v in vals if len(re.sub(r"\D", "", v)) >= 6}
    words = {w.lower() for row in src.execute("select stuff_name, stuff_father from main_stuff")
             for v in row for w in WORD.findall(v or "") if len(w) >= 4}
    return by_col, digit_ids, words


def verify(src: sqlite3.Connection, out: Path, generic: set[str]) -> None:
    by_col, digit_ids, words = sensitive_values(src)
    db = sqlite3.connect(out)
    for (table, col), originals in by_col.items():
        kept = sum(1 for (v,) in db.execute(f"select distinct {col} from {table}") if v in originals)
        assert not kept, f"{table}.{col}: {kept} original values kept"
    raw = out.read_bytes()  # whole file, so leftovers in free pages or other columns count too
    leaked = sum(1 for v in digit_ids if v.encode() in raw)
    assert not leaked, f"{leaked} original identifiers still in the file"
    texts = " ".join(str(v) for t, c in (("main_sale", "car_name"), ("main_cost", "cost_name"), ("main_stuff", "stuff_name"),
                                          ("main_stuff", "stuff_father")) for (v,) in db.execute(f"select {c} from {t}") if v).lower()
    fake_vocab = {w.lower() for w in FIRST + LAST}
    survivors = sorted(w for w in words - generic - fake_vocab if re.search(rf"\b{re.escape(w)}\b", texts))
    assert not survivors, f"{len(survivors)} real staff name words still in free text"
    for table, money in (("main_sale", "sale_total"), ("main_cost", "cost_amount"), ("main_salary", "total"),
                         ("main_dues", "due_total")):
        q = f"select count(*), sum({money}) from {table}"
        assert src.execute(q).fetchone() == db.execute(q).fetchone(), f"{table} counts or sums changed"
    db.close()


def main(src_path: str, out_path: str) -> None:
    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src_path, out)
    src = sqlite3.connect(f"file:{src_path}?mode=ro", uri=True)
    db = sqlite3.connect(out)
    db.execute("pragma secure_delete = on")
    for table in MUST_BE_EMPTY:
        if db.execute(f"select count(*) from {table}").fetchone()[0]:
            raise SystemExit(f"{table} has rows: add anonymization rules for it first")
    generic = generic_words(db)
    word_map = anonymize_staff(db, generic)
    report = {"staff name words mapped": len(word_map)}
    for (mobile,) in db.execute("select distinct customer_name from main_sale where coalesce(customer_name, '') not in ('', '01')").fetchall():
        db.execute("update main_sale set customer_name = ? where customer_name = ?", (fake_mobile(mobile), mobile))
    for (reg,) in db.execute("select distinct car_reg from main_sale where coalesce(car_reg, '') != ''").fetchall():
        db.execute("update main_sale set car_reg = ? where car_reg = ?", (fake_reg(reg), reg))
    report["main_sale.car_name changed"] = scrub_free_text(db, "main_sale", "sale_id", "car_name", word_map)
    report["main_cost.cost_name changed"] = scrub_free_text(db, "main_cost", "cost_id", "cost_name", word_map)
    report["django_session rows removed"] = db.execute("delete from django_session").rowcount
    db.commit()
    db.execute("vacuum")  # drop freed pages that still hold the original text
    db.close()
    verify(src, out, generic)
    for k, v in report.items():
        print(f"{k}: {v}")
    print(f"verified: no original mobile, NID, address, registration or staff name left in {out}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
