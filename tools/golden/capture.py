"""Capture what the old Django app computes, as JSON: the parity oracle for the Next.js rebuild.

Drives the old app's own views through Django's test client with the clock frozen, on a scratch
copy of a database, and saves:
  read/   the numbers every report shows
  write/  the rows each form adds, changes or deletes (every scenario starts from a fresh copy)
  read/defects.json  how the known defects actually fail (REDESIGN_PROMPT.md §4)

Usage, from the repo root, with the old app's venv:
    .venv/Scripts/python.exe tools/golden/capture.py golden/anon/db.anon.sqlite3 golden/anon
    .venv/Scripts/python.exe tools/golden/capture.py data/db.work.sqlite3 golden/real   # never committed
"""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import sys
from contextlib import closing
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, Callable

from dateutil.relativedelta import relativedelta
from freezegun import freeze_time

REPO = Path(__file__).resolve().parents[2]
TODAY = date(2026, 12, 17)  # last day with sales in the data; "today" for every capture
SCRATCH = REPO / "data" / "scratch" / "golden.sqlite3"
LARGE = 25  # beyond this many added/removed rows per table, store a summary instead
MONEY = {"sale_total", "due_total", "due_received", "cost_amount", "total", "stuff_salary",
         "service_charge", "item_cost", "item_charge"}
SALARY_KEYS = ["stuff", "total", "received", "remaining", "status", "start_date", "end_date"]
STATEMENT_KEYS = ["statement", "grand_sale_total", "grand_cost_total", "grand_salary_total",
                  "grand_due_received_total", "profit", "today_profit", "monthly_totals", "grand_profit_total",
                  "start_date", "end_date", "upd_total_today", "cash_total_today", "bkash_total_today",
                  "card_total_today", "nagad_total_today"]


# ---------- Django and JSON ----------

def boot_django(db: Path) -> None:
    os.environ["DJANGO_DB_PATH"] = str(db)
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "kingsapp.settings")
    sys.path.insert(0, str(REPO / "kingsapp"))
    import django
    django.setup()
    from django.test.utils import setup_test_environment
    setup_test_environment(debug=False)  # makes response.context available; no query log


def to_json(v: Any) -> Any:
    from django.core.paginator import Page
    from django.db.models import Model, QuerySet
    if isinstance(v, Decimal):
        return str(v)  # compare numerically in the new app's tests, not as text
    if isinstance(v, (date, datetime)):
        return v.isoformat()
    if isinstance(v, Model):
        data = {f.attname: to_json(getattr(v, f.attname)) for f in v._meta.concrete_fields}
        for name, related in v._state.fields_cache.items():  # relations the view loaded with select_related
            data[name] = to_json(related)
        return data
    if isinstance(v, Page):
        return {"number": v.number, "num_pages": v.paginator.num_pages, "count": v.paginator.count,
                "rows": [to_json(o) for o in v.object_list]}
    if isinstance(v, dict):
        return {str(to_json(k)): to_json(x) for k, x in v.items()}
    if isinstance(v, (list, tuple, QuerySet)):
        return [to_json(x) for x in v]
    return v


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=1, sort_keys=True, ensure_ascii=False) + "\n", encoding="utf-8",
                    newline="\n")


def fresh_copy(source: Path, target: Path) -> None:
    """A consistent copy via SQLite's backup API, with no leftover journal from a crashed run."""
    from django.db import connections
    connections.close_all()  # Windows can't replace a file that's still open
    for suffix in ("", "-journal", "-wal", "-shm"):
        Path(f"{target}{suffix}").unlink(missing_ok=True)
    with closing(sqlite3.connect(f"{source.as_uri()}?mode=ro", uri=True)) as src, closing(sqlite3.connect(target)) as dst:
        src.backup(dst)


def page(method: str, path: str, data: dict | None = None, keys: list[str] = ()) -> dict:
    """One request from a fresh browser, so a range remembered by another report can't leak in."""
    from django.test import Client
    resp = getattr(Client(), method)(path, data or {})
    out = {"request": {"method": method.upper(), "path": path, "data": data or {}}, "status": resp.status_code}
    if keys:
        out["context"] = {k: to_json(resp.context.get(k)) if resp.context else None for k in keys}
    return out


def month_ranges(n: int) -> list[tuple[date, date]]:
    """The last n calendar months, oldest first, ending with TODAY's month."""
    first = TODAY.replace(day=1)
    starts = [first - relativedelta(months=i) for i in range(n - 1, -1, -1)]
    return [(s, s + relativedelta(months=1, days=-1)) for s in starts]


def salary_periods(n: int) -> list[tuple[date, date]]:
    """The last n salary periods (15th to 14th), oldest first, ending with the one containing TODAY."""
    anchor = TODAY.replace(day=15) - relativedelta(months=0 if TODAY.day >= 15 else 1)
    starts = [anchor - relativedelta(months=i) for i in range(n - 1, -1, -1)]
    return [(s, s + relativedelta(months=1, day=14)) for s in starts]


# ---------- read side ----------

def capture_reads() -> dict[str, Any]:
    from django.db.models import Count
    from django.test import Client
    from main.models import Cost, Sale, Stuff
    r: dict[str, Any] = {"monthly_statement_default": page("get", "/monthly-statement/", keys=STATEMENT_KEYS)}
    r["sale_form"] = page("get", "/sale/", keys=["current_memo_id"])
    r["jobcard_form"] = page("get", "/job-card/", keys=["order_id"])
    r["sales_today"] = page("get", "/sales-list/", keys=["sales"])
    for p in (1, 2):
        r[f"sales_all_p{p}"] = page("get", "/sales-list-all/", {"page": p}, keys=["sales"])
    mobile = (Sale.objects.exclude(customer_name__in=["", "01"]).exclude(customer_name__isnull=True)
              .order_by("sale_id").values_list("customer_name", flat=True).first()) or "01"
    reg = (Sale.objects.exclude(car_reg="").exclude(car_reg__isnull=True)
           .order_by("sale_id").values_list("car_reg", flat=True).first()) or ""
    r["sales_search_mobile"] = page("get", "/sales-list-all/", {"mobile": mobile}, keys=["sales"])
    r["sales_search_registration"] = page("get", "/sales-list-all/", {"registration": reg[:9]}, keys=["sales"])
    for start, end in month_ranges(3):
        rng, tag = {"start_date": start.isoformat(), "end_date": end.isoformat()}, start.strftime("%Y_%m")
        r[f"sales_range_{tag}"] = page("post", "/sales-list-previous/", rng, keys=["sales", "total_amount"])
        r[f"sales_by_service_{tag}"] = page("post", "/sales-list-month/", rng, keys=["sales", "grand_total", "month"])
        r[f"costs_range_{tag}"] = page("post", "/costs-list-month/", rng, keys=["costs", "total_amount"])
    r["dues"] = page("get", "/dues-list/", keys=["dues"])
    r["dues_pending"] = page("get", "/dues-list-pending/", keys=["dues"])
    r["costs_today"] = page("get", "/costs-list-day/", keys=["costs", "total_amount", "current_date"])
    r["costs_all_p1"] = page("get", "/costs-list/", keys=["costs"])
    common_cost = (Cost.objects.values("cost_name").annotate(n=Count("cost_id")).order_by("-n", "cost_name")
                   .first()["cost_name"])
    r["costs_search"] = page("get", "/costs-list/", {"search": common_cost}, keys=["costs"])
    r["salary_list"] = page("get", "/salary-list/", keys=["salaries"])
    staff = list(Stuff.objects.order_by("stuff_id"))
    first_word = ((staff[0].stuff_name or "").split() or [""])[0]
    r["salary_search"] = page("get", "/salary-list/", {"q": first_word}, keys=["salaries"])
    r["salary_view"] = page("get", "/salary/view", keys=["stuffs"])
    periods = salary_periods(12)
    r["salary_reports"] = {
        s.stuff_id: {"default": page("get", f"/salary_report/{s.stuff_id}/", keys=SALARY_KEYS),
                     **{start.isoformat(): page("get", f"/salary_report/{s.stuff_id}/",
                                                {"start_date": start.isoformat(), "end_date": end.isoformat()},
                                                keys=SALARY_KEYS)
                        for start, end in periods}}
        for s in staff}
    start, end = periods[-1]
    r["salary_info_json"] = {s.stuff_id: Client().get(f"/getSalaryInfo/{s.stuff_id}",
                                                      {"start_date": start.isoformat(), "end_date": end.isoformat()}).json()
                             for s in staff[:5]}
    for name, path, key in [("stock_list", "/stock_list/", "stocks"), ("item_list", "/item-list/", "items"),
                            ("service_list", "/service-list/", "services"), ("staff_list", "/stuff-list/", "stuffs"),
                            ("car_list", "/car-list/", "cars"), ("jobcard_list", "/jobcard_list/", "jobcards")]:
        r[name] = page("get", path, keys=[key])
    for start, end in month_ranges(12):
        r[f"monthly_statement_{start:%Y_%m}"] = page(
            "post", "/monthly-statement/", {"start_date": start.isoformat(), "end_date": end.isoformat()},
            keys=STATEMENT_KEYS)
    r["month_to_month"] = page("get", "/month-to-month-statement/", keys=["month_to_month_profits", "grand_profit"])
    return r


def outcome(call: Callable[[], Any]) -> str:
    try:
        resp = call()
        location = resp.get("Location")
        return f"HTTP {resp.status_code}" + (f" -> {location}" if location else "")
    except Exception as exc:  # how the old app fails is exactly what we're recording
        return f"{type(exc).__name__}: {str(exc).splitlines()[0][:160]}"


def defect_evidence() -> dict[str, str]:
    from django.test import Client
    from main import globals as old_login
    from main.models import Stock
    c, ev = Client(), {}
    ev["7: edit stock"] = outcome(lambda: c.get(f"/edit_stock/{Stock.objects.order_by('stock_id').first().stock_id}/"))
    ev["7: search stock"] = outcome(lambda: c.get("/search_stock/", {"search_query": "oil"}))
    ev["8: edit sale"] = outcome(lambda: c.get("/edit-sale/1/"))
    day = TODAY.isoformat()
    ev["9: monthly statement, one-day range"] = outcome(
        lambda: Client().post("/monthly-statement/", {"start_date": day, "end_date": day}, follow=True))
    leak = Client()
    leak.post("/sales-list-previous/", {"start_date": "2026-10-01", "end_date": "2026-10-31"})
    ctx = leak.get("/monthly-statement/").context
    ev["9: monthly statement after picking Oct 2026 on the sales report"] = f"shows {ctx['start_date']} to {ctx['end_date']}"
    old_login.is_logged_in = True  # what one successful login, in any browser, does
    ev["1: after one login, a different browser with no cookies opens /sales-list/"] = outcome(
        lambda: Client().get("/sales-list/"))
    Client().get("/")  # anyone opening the login page...
    ev["1: after anyone opens /, any browser opens /sales-list/"] = outcome(lambda: Client().get("/sales-list/"))
    ev["1: logged out, /car-list/"] = outcome(lambda: Client().get("/car-list/"))
    ev["1: logged out, /month-to-month-statement/"] = outcome(lambda: Client().get("/month-to-month-statement/"))
    old_login.is_logged_in = True
    return ev


# ---------- write side ----------

def snapshot(db: Path) -> dict[str, dict[Any, dict[str, Any]]]:
    with closing(sqlite3.connect(f"{db.as_uri()}?mode=ro", uri=True)) as conn:
        conn.row_factory = sqlite3.Row
        tables = [t for (t,) in conn.execute("select name from sqlite_master where type='table' and name like 'main_%'")]
        out = {}
        for t in tables:
            pk = next(col[1] for col in conn.execute(f"pragma table_info({t})") if col[5])
            out[t] = {row[pk]: dict(row) for row in conn.execute(f"select * from {t}")}
        return out


def summarize(rows: list[dict[str, Any]]) -> Any:
    if len(rows) <= LARGE:
        return rows
    sums = {k: sum(r[k] or 0 for r in rows) for k in rows[0] if k in MONEY}
    return {"count": len(rows), "money_sums": sums, "first": rows[:10]}


def diff(before: dict, after: dict) -> dict[str, Any]:
    changes = {}
    for table in sorted(after):
        b, a = before.get(table, {}), after[table]
        added = [a[k] for k in sorted(a.keys() - b.keys())]
        removed = [b[k] for k in sorted(b.keys() - a.keys())]
        changed = [{"pk": k, **{f: [b[k][f], a[k][f]] for f in a[k] if a[k][f] != b[k][f]}}
                   for k in sorted(a.keys() & b.keys()) if a[k] != b[k]]
        if added or removed or changed:
            changes[table] = {"added": summarize(added), "removed": summarize(removed), "changed": changed}
    return changes


class Recorder:
    """A test client that logs each request and records row changes at each checkpoint."""

    def __init__(self, db: Path) -> None:
        from django.test import Client
        self.client, self.db = Client(), db
        self.steps: list[dict] = []
        self.checkpoints: list[dict] = []
        self._last = snapshot(db)

    def _log(self, method: str, path: str, data: dict | None, resp: Any) -> Any:
        self.steps.append({"method": method, "path": path, "data": data or {}, "status": resp.status_code,
                           "redirect": resp.get("Location")})
        return resp

    def get(self, path: str, data: dict | None = None, **extra: Any) -> Any:
        return self._log("GET", path, data, self.client.get(path, data or {}, **extra))

    def post(self, path: str, data: dict) -> Any:
        return self._log("POST", path, data, self.client.post(path, data))

    def checkpoint(self, label: str) -> None:
        now = snapshot(self.db)
        self.checkpoints.append({"after": label, "changes": diff(self._last, now)})
        self._last = now


def memo_rows(rows: list[tuple]) -> dict[str, str]:
    data = {"sale_date": TODAY.isoformat()}
    for i, (staff, mobile, car, color, reg, service, total, paid, status) in enumerate(rows, 1):
        data |= {f"stuff{i}": str(staff), f"customer-name{i}": mobile, f"car-name{i}": car, f"color{i}": color,
                 f"car-registration{i}": reg, f"service{i}": str(service), f"total{i}": str(total),
                 f"paid-total{i}": str(paid), f"payment-status{i}": status}
    return data


def sc_memo_mixed(c: Recorder) -> dict:
    """A 3-row memo: cash in full, bKash short by 200 (no due row), unpaid with 1000 still owed."""
    from main.models import Service, Stuff
    memo = c.get("/sale/").context["current_memo_id"]
    st = list(Stuff.objects.order_by("stuff_id").values_list("stuff_id", flat=True)[:3])
    sv = list(Service.objects.order_by("service_id")[:3])
    c.post("/create_sale/", memo_rows([
        (st[0], "01711000001", "Axio", "white", "", sv[0].service_id, sv[0].service_charge, sv[0].service_charge, "cash"),
        (st[1], "01", "Premio", "black", "Chatta Metro-Ga 11-1111", sv[1].service_id, 1000, 800, "bkash"),
        (st[2], "01811000002", "Noah", "silver", "", sv[2].service_id, 1500, 500, "unpaid")]))
    c.checkpoint("save memo")
    return {"memo_number_on_form": memo}


def sc_memo_overwrites_old_due(c: Recorder) -> dict:
    """§4 item 5: saving memo N rewrites the due of the old sale whose id is N."""
    from main.models import Dues, Sale, Service, Stuff
    memo = c.get("/sale/").context["current_memo_id"]
    st, sv = Stuff.objects.order_by("stuff_id").first(), Service.objects.order_by("service_id").first()
    victim = Sale.objects.filter(sale_id=memo).first() or Sale.objects.create(  # an old unpaid sale with that id
        sale_id=memo, memo_id=1, sale_date=date(2024, 5, 1), customer_name="01", car_name="Axio", color="white",
        car_reg="", service=sv, stuff=st, sale_total=0, payment_status="unpaid")
    planted = Dues.objects.create(memo_id=victim, due_date=victim.sale_date, due_total=750, due_received=0)
    c.checkpoint("plant a 750 due on the old sale whose id equals the next memo number")
    c.post("/create_sale/", memo_rows([(st.stuff_id, "01", "Axio", "white", "", sv.service_id,
                                        sv.service_charge, sv.service_charge, "cash")]))
    c.checkpoint("save a fully paid memo")
    return {"memo_number_on_form": memo, "planted_due_id": planted.due_id}


def sc_due_partial_collect(c: Recorder) -> dict:
    """Collect half of the first outstanding due."""
    from django.db.models import F
    from main.models import Dues
    due = Dues.objects.filter(due_total__gt=F("due_received")).order_by("due_id").first()
    c.post(f"/update_due/{due.due_id}/", {f"receive-{due.due_id}": str((due.due_total - due.due_received) / 2)})
    c.checkpoint("collect half")
    return {"due_id": due.due_id}


def sc_expenses(c: Recorder) -> dict:
    """Three expense rows in one form (one with no name), then edit and delete one."""
    from main.models import Cost
    c.post("/create_cost/", {"cost_date": TODAY.isoformat(), "cost_name1": "Lunch", "total1": "350",
                             "cost_name2": "Electric bill", "total2": "4200", "cost_name3": "", "total3": "100"})
    c.checkpoint("save three expenses")
    today_total = to_json(c.get("/costs-list-day/").context["total_amount"])
    cost = Cost.objects.order_by("-cost_id").first()
    c.post(f"/update-cost/{cost.cost_id}/", {"cost_name": "Edited expense", "cost_amount": "123"})
    c.checkpoint("edit one")
    c.get(f"/delete-cost/{cost.cost_id}/", HTTP_REFERER="/costs-list-day/")
    c.checkpoint("delete it")
    return {"todays_total_after_save": today_total}


def sc_salary(c: Recorder) -> dict:
    """Pay half a salary, then the rest; then edit the latest payment; then delete it."""
    from main.models import Salary, Stuff
    st = Stuff.objects.filter(stuff_salary__gt=0).order_by("stuff_id").first()
    half = st.stuff_salary / 2
    for label, amount in (("pay half", half), ("pay the rest", st.stuff_salary - half)):
        c.post("/create_salary/", {"salary_date": TODAY.isoformat(), "stuff": str(st.stuff_id), "pay_amt": str(amount)})
        c.checkpoint(label)
    pay = Salary.objects.order_by("-salary_id").first()
    start, end = salary_periods(1)[0]
    c.post(f"/update-salary/{pay.salary_id}/", {"salary_date": pay.salary_date.isoformat(), "stuff": str(pay.stuff_id),
                                                "start_date": start.isoformat(), "end_date": end.isoformat(),
                                                "new_tt": str(pay.total + 100)})
    c.checkpoint("edit the latest payment (+100)")
    c.get(f"/delete-salary/{pay.salary_id}/")
    c.checkpoint("delete it")
    return {"stuff_id": st.stuff_id, "monthly_salary": str(st.stuff_salary)}


def sc_item_and_stock(c: Recorder) -> dict:
    """New item (gets a stock row at 0), buy 5, sell 2 (§4 item 7: not saved), set qty, edit, delete."""
    from main.models import Item, Stock
    c.post("/create_item/", {"service_name": "Engine Oil 4L", "service_cost": "2800", "service_charge": "3400"})
    c.checkpoint("create item")
    item = Item.objects.order_by("-item_id").first()
    c.post("/create_stock/", {"service": str(item.item_id), "quantity": "5", "grand-total": "14000"})
    c.checkpoint("buy 5")
    c.post("/sell-item/", {"service": str(item.item_id), "quantity-sell": "2", "grand-total-sale": "6800"})
    c.checkpoint("sell 2")
    qty = c.get("/get-item-qty/", {"item_id": item.item_id}).json()
    stock = Stock.objects.get(item=item)
    c.post(f"/update_stock/{stock.stock_id}/", {f"qty{stock.stock_id}": "7"})
    c.checkpoint("set quantity to 7")
    c.post(f"/update-item/{item.item_id}/", {"item_name": "Engine Oil 4L (synthetic)", "item_cost": "3000",
                                             "item_charge": "3600"})
    c.checkpoint("edit item")
    c.get(f"/delete-item/{item.item_id}/")
    c.checkpoint("delete item")
    orphan = Stock.objects.order_by("stock_id").first()
    c.get(f"/delete_stock/{orphan.stock_id}/")
    c.checkpoint("delete a stock row")
    return {"qty_lookup_after_sell": qty}


def sc_service(c: Recorder) -> dict:
    """Create a service; edit one that has sales; delete it (§4 item 4: its sales go too)."""
    from django.db.models import Count
    from main.models import Service
    c.post("/create_service/", {"service_name": "Ceramic coating", "service_charge": "15000"})
    c.checkpoint("create service")
    svc = Service.objects.annotate(n=Count("sale")).filter(n__gt=0).order_by("n", "service_id").first()
    c.post(f"/update-service/{svc.service_id}/", {"service_name": f"{svc.service_name} (edited)",
                                                  "service_charge": "999"})
    c.checkpoint("edit a service that has sales")
    c.get(f"/delete-service/{svc.service_id}/")
    c.checkpoint("delete it")
    return {"service_id": svc.service_id, "its_sales_before_delete": svc.n}


def sc_staff(c: Recorder) -> dict:
    """Create and edit a staff member; delete one with history (§4 item 4: sales and salaries go too)."""
    from django.db.models import Count
    from main.models import Stuff
    fields = {"stuff_name": "Test Staff", "join_date": "2026-12-01", "stuff_father": "Test Father",
              "stuff_nid": "1234567890", "stuff_address": "House 1, Road 1, Agrabad, Chattogram",
              "stuff_mobile": "01700000000", "stuff_salary": "12000", "duty_days": "26"}
    c.post("/create_stuff/", fields)
    c.checkpoint("create staff")
    new = Stuff.objects.order_by("-stuff_id").first()
    c.post(f"/update-stuff/{new.stuff_id}/", fields | {"stuff_salary": "13000"})
    c.checkpoint("edit staff")
    victim = (Stuff.objects.annotate(sales=Count("sale", distinct=True), pays=Count("salary", distinct=True))
              .filter(sales__gt=0).order_by("sales", "stuff_id").first())
    c.get(f"/delete-stuff/{victim.stuff_id}/")
    c.checkpoint("delete a staff member who has history")
    return {"deleted_stuff_id": victim.stuff_id, "their_sales": victim.sales, "their_salary_payments": victim.pays}


def sc_car(c: Recorder) -> dict:
    """Create, edit and delete a car."""
    from main.models import Car
    c.post("/create_car/", {"car_name": "Axio", "car_color": "white"})
    c.checkpoint("create car")
    car = Car.objects.order_by("-car_id").first()
    c.post(f"/update-car/{car.car_id}/", {"car_name": "Axio 2018", "car_color": "pearl white"})
    c.checkpoint("edit car")
    c.get(f"/delete-car/{car.car_id}/")
    c.checkpoint("delete car")
    return {}


def sc_jobcard(c: Recorder) -> dict:
    """A job card with two requests, a diagnosis and a material line; view it; delete it."""
    order = c.get("/job-card/").context["order_id"]
    c.post("/create_jobcard/", {
        "order": str(order), "date1": TODAY.isoformat(), "name": "Karim Hossain",
        "address": "House 7, Road 3, Agrabad, Chattogram", "phone": "01700000001", "chassisNo": "NZE141-0000001",
        "vehicleName": "Toyota Axio", "modelYear": "2012", "model": "NZE141", "engineNo": "1NZ-0000001",
        "vehicleReg": "Chatta Metro-Ga 11-0001", "engineerName": "Rafiq Uddin", "technicianname": "Sohel Mia",
        "slno_1": "1", "customerRequest_1": "AC not cooling", "category_1": "AC", "laborCharge_1": "1500",
        "slno_2": "2", "customerRequest_2": "Engine noise", "category_2": "Mechanical", "laborCharge_2": "800",
        "dslno_1": "1", "diagnosis_1": "Compressor clutch worn",
        "mslno_1": "1", "mat_des_1": "AC gas", "mat_qty_1": "1", "mat_price_1": "2500", "req_des_1": "Clutch plate",
        "req_qty_1": "1", "mat_sign_1": "Rafiq Uddin"})
    c.checkpoint("save job card")
    keys = ["jobcard_records", "customer_records", "diagnosis_records", "issue_demand_records",
            "issue_demand_engineer_records"]
    view = c.get(f"/view_jobcard/{order}").context
    shown = {k: to_json(view.get(k)) for k in keys}  # before the delete: unread querysets would come back empty
    c.get(f"/delete_jobcard/{order}")
    c.checkpoint("delete job card")
    return {"order_number_on_form": order, "view": shown}


def sc_delete_sale_with_due(c: Recorder) -> dict:
    """Delete a sale that has a due: the due goes with it."""
    from main.models import Dues
    due = Dues.objects.order_by("due_id").first()
    c.get(f"/delete-sale/{due.memo_id_id}/", HTTP_REFERER="/sales-list-all/")
    c.checkpoint("delete sale")
    return {"sale_id": due.memo_id_id}


SCENARIOS: dict[str, Callable[[Recorder], dict]] = {
    "memo_mixed": sc_memo_mixed, "memo_overwrites_old_due": sc_memo_overwrites_old_due,
    "due_partial_collect": sc_due_partial_collect, "expenses": sc_expenses, "salary": sc_salary,
    "item_and_stock": sc_item_and_stock, "service": sc_service, "staff": sc_staff, "car": sc_car,
    "jobcard": sc_jobcard, "delete_sale_with_due": sc_delete_sale_with_due}


def run_scenarios(source: Path, out_dir: Path) -> None:
    for name, scenario in SCENARIOS.items():
        fresh_copy(source, SCRATCH)
        rec = Recorder(SCRATCH)
        notes = scenario(rec)
        write_json(out_dir / "write" / f"{name}.json", {"scenario": scenario.__doc__, "today": TODAY.isoformat(),
                                                        "steps": rec.steps, "checkpoints": rec.checkpoints,
                                                        "notes": notes})


def main(source_arg: str, out_arg: str) -> None:
    source, out_dir = Path(source_arg).resolve(), Path(out_arg).resolve()
    SCRATCH.parent.mkdir(parents=True, exist_ok=True)
    boot_django(SCRATCH)  # connects lazily, so the copy below is what Django opens
    fresh_copy(source, SCRATCH)
    import django
    from main import globals as old_login
    old_login.is_logged_in = True  # the old app's site-wide login flag (§4 item 1)
    with freeze_time(TODAY.isoformat()):
        reads = capture_reads()
        reads["defects"] = defect_evidence()
        for name, data in reads.items():
            write_json(out_dir / "read" / f"{name}.json", data)
        run_scenarios(source, out_dir)
    write_json(out_dir / "manifest.json", {
        "today": TODAY.isoformat(), "source": source.name, "django": django.get_version(),
        "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
        "row_counts": {t: len(rows) for t, rows in snapshot(source).items()},
        "reads": sorted(reads), "scenarios": sorted(SCENARIOS)})
    from django.db import connections
    connections.close_all()
    for suffix in ("", "-journal", "-wal", "-shm"):  # the scratch copy may hold real data
        Path(f"{SCRATCH}{suffix}").unlink(missing_ok=True)
    print(f"wrote {len(reads)} read captures and {len(SCENARIOS)} write scenarios to {out_dir}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
