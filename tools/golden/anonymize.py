"""Make an anonymized copy of the shop database for screenshots and committed test fixtures.

Personal data is replaced with deterministic fakes (the same real value always gets the same
fake within one run, so searches and relations keep working). Amounts, dates, services and
every relation are kept exactly. The key is random per run and never stored, so a fake can't
be traced back to the real value. The copy is built and verified in data/scratch (git-ignored)
and only then moved to the output path, so a failed run never leaves real data there.

Usage, from the repo root:
    python tools/golden/anonymize.py data/db.work.sqlite3 golden/anon/db.anon.sqlite3
Free-text values kept because they are common are listed in data/anon-kept-values.txt for a
one-off human review (that file is git-ignored).
"""
from __future__ import annotations

import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import sys
from collections import Counter
from contextlib import closing
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
TMP = REPO / "data" / "scratch" / "anon.tmp.sqlite3"
KEPT_REPORT = REPO / "data" / "anon-kept-values.txt"
KEY = secrets.token_bytes(32)
FIRST = ["Rahim", "Karim", "Jamal", "Kamal", "Selim", "Rafiq", "Habib", "Sohel", "Shakil", "Rasel",
         "Mamun", "Faruk", "Babul", "Jahid", "Nayeem", "Tanvir", "Sabbir", "Arif", "Rubel", "Shahin",
         "Masud", "Liton", "Polash", "Riyad", "Imran", "Sumon", "Biplob", "Rony", "Sakib", "Fahim"]
LAST = ["Hossain", "Uddin", "Ahmed", "Islam", "Rahman", "Mia", "Chowdhury", "Khan", "Alam", "Sarkar"]
AREAS = ["Agrabad", "Halishahar", "Pahartali", "Khulshi", "Panchlaish", "Bayezid", "Chawkbazar", "Patenga"]
REG_LETTERS = ["Ka", "Kha", "Ga", "Gha", "Cha", "Ta", "Tha", "Ba", "Ha"]
KEEP_IF_SEEN = 5  # free text this common is generic ("Lunch", "Axio"); rarer text may identify someone
WORD = re.compile(r"[^\W\d_]{2,}")  # letters in any script (Bangla too), 2 or more
PHONE = re.compile(r"01\d{9}")
FREE_TEXT = [("main_sale", "sale_id", "car_name"), ("main_sale", "sale_id", "color"),
             ("main_cost", "cost_id", "cost_name")]
# Tables that would need rules before they can hold data; the run stops if they aren't empty.
MUST_BE_EMPTY = ["main_jobcard", "main_customerrequest", "main_diagnosis", "main_issuedemand",
                 "main_issuedemandengineer", "auth_user", "django_admin_log"]
KNOWN_PREFIXES = ("main_", "auth_", "django_", "sqlite_autoindex_", "sqlite_sequence")


def fail(message: str) -> None:
    raise SystemExit(f"anonymize: {message}")


def read_only(path: Path) -> sqlite3.Connection:
    return sqlite3.connect(f"{path.resolve().as_uri()}?mode=ro", uri=True)


def digits(value: str) -> str:
    return re.sub(r"\D", "", value)


def has_phone(value: str) -> bool:
    """Also catches numbers written as "01711 223344", "01711-223344" or "+88 01711223344"."""
    return bool(PHONE.search(digits(value)))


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


def text_values(db: sqlite3.Connection) -> list[str]:
    """Every text value in every main_* table."""
    out = []
    for (table,) in db.execute("select name from sqlite_master where type='table' and name like 'main_%'"):
        cols = [c[1] for c in db.execute(f"pragma table_info({table})") if re.search("char|text", c[2], re.I)]
        for col in cols:
            out += [v for (v,) in db.execute(f"select {col} from {table}") if v]
    return out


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


def personal_words(value: str | None, generic: set[str]) -> list[str]:
    return [w for w in WORD.findall(value or "") if w.lower() not in generic]


def anonymize_staff(db: sqlite3.Connection, generic: set[str], first: list[str], last: list[str]) -> dict[str, str]:
    """Replace staff personal data; return real name word -> fake name word, for free text."""
    word_map: dict[str, str] = {}
    rows = db.execute("select stuff_id, stuff_name, stuff_father, stuff_nid, stuff_address, stuff_mobile "
                      "from main_stuff").fetchall()
    for sid, name, father, nid, address, mobile in rows:
        new = {}
        for col, real in (("stuff_name", name), ("stuff_father", father)):
            personal = personal_words(real, generic)
            if not personal:
                continue  # empty, or a workshop section name like "Wash"
            fake = f"{first[h(real, 'first') % len(first)]} {last[h(real, 'last') % len(last)]}"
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


def scrub_free_text(db: sqlite3.Connection, table: str, pk: str, col: str,
                    word_map: dict[str, str]) -> tuple[int, list[str]]:
    """Swap staff names inside the text, then replace rare values with common ones."""
    pattern = re.compile(r"\b(" + "|".join(map(re.escape, sorted(word_map, key=len, reverse=True))) + r")\b",
                         re.IGNORECASE) if word_map else None
    rows = db.execute(f"select {pk}, {col} from {table} where coalesce({col}, '') != ''").fetchall()
    swapped = {r[0]: pattern.sub(lambda m: word_map[m.group(0).lower()], r[1]) if pattern else r[1] for r in rows}
    counts = Counter(swapped.values())
    common = sorted(v for v, k in counts.items() if k >= KEEP_IF_SEEN and not has_phone(v))
    if not common:
        fail(f"{table}.{col}: no value is common enough to keep; add a rule")
    changed = 0
    for row_pk, original in rows:
        value = swapped[row_pk]
        if counts[value] < KEEP_IF_SEEN or has_phone(value):
            value = common[h(value, col) % len(common)]
        if value != original:
            db.execute(f"update {table} set {col} = ? where {pk} = ?", (value, row_pk))
            changed += 1
    return changed, common


def anonymize(db: sqlite3.Connection, generic: set[str], first: list[str], last: list[str]) -> tuple[dict, dict]:
    db.execute("pragma secure_delete = on")
    check_schema(db)
    word_map = anonymize_staff(db, generic, first, last)
    report: dict[str, int] = {"staff name words mapped": len(word_map)}
    for pk, mobile in db.execute("select sale_id, customer_name from main_sale "
                                 "where coalesce(customer_name, '') not in ('', '01')").fetchall():
        db.execute("update main_sale set customer_name = ? where sale_id = ?", (fake_mobile(mobile), pk))
    for pk, reg in db.execute("select sale_id, car_reg from main_sale where coalesce(car_reg, '') != ''").fetchall():
        db.execute("update main_sale set car_reg = ? where sale_id = ?", (fake_reg(reg), pk))
    kept: dict[str, list[str]] = {}
    for table, pk, col in FREE_TEXT:
        report[f"{table}.{col} changed"], kept[f"{table}.{col}"] = scrub_free_text(db, table, pk, col, word_map)
    report["django_session rows removed"] = db.execute("delete from django_session").rowcount
    db.commit()
    db.execute("vacuum")  # drop freed pages that still hold the original text
    return report, kept


def verify(src: sqlite3.Connection, out: Path, generic: set[str]) -> None:
    with closing(read_only(out)) as db:
        for table, col in (("main_sale", "customer_name"), ("main_sale", "car_reg"), ("main_stuff", "stuff_nid"),
                           ("main_stuff", "stuff_address"), ("main_stuff", "stuff_mobile")):
            originals = {v for (v,) in src.execute(f"select {col} from {table}") if v and v != "01"}
            kept = sum(1 for (v,) in db.execute(f"select distinct {col} from {table}") if v in originals)
            if kept:
                fail(f"{table}.{col}: {kept} original values kept")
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
        generic = {w.lower() for (n,) in src.execute("select service_name from main_service")
                   for w in WORD.findall(n or "")}
        real = {w.lower() for row in src.execute("select stuff_name, stuff_father from main_stuff")
                for v in row for w in WORD.findall(v or "")}
        first = [w for w in FIRST if w.lower() not in real]  # a fake must never equal a real name word
        last = [w for w in LAST if w.lower() not in real]
        if not first or not last:
            fail("every fake name collides with a real one; extend FIRST/LAST")
        for suffix in ("", "-journal", "-wal", "-shm"):
            Path(f"{TMP}{suffix}").unlink(missing_ok=True)
        try:
            with closing(sqlite3.connect(TMP)) as db:
                src.backup(db)  # consistent copy, even with a journal or WAL next to the source
                report, kept = anonymize(db, generic, first, last)
            verify(src, TMP, generic)
        except BaseException:
            TMP.unlink(missing_ok=True)
            raise
    os.replace(TMP, out)
    KEPT_REPORT.write_text("\n".join(f"[{col}]\n" + "\n".join(vals) for col, vals in kept.items()) + "\n",
                           encoding="utf-8")
    for k, v in report.items():
        print(f"{k}: {v}")
    print(f"verified, then written to {out}; kept common values listed in {KEPT_REPORT.relative_to(REPO)}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
