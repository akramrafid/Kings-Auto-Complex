import type { DatabaseSync } from "node:sqlite";
import { runTransaction } from "@/lib/db";
import { toMoneyNumber } from "@/lib/money";

export interface ServiceRecord {
  serviceId: number;
  serviceName: string;
  serviceCharge: string;
  saleCount: number;
  isArchived: boolean;
}

export interface StaffRecord {
  staffId: number;
  joinDate: string;
  staffName: string;
  fatherName: string;
  nid: string;
  address: string;
  mobile: string;
  monthlySalary: string;
  dutyDays: number;
  saleCount: number;
  salaryCount: number;
  isArchived: boolean;
}

export interface ItemRecord {
  itemId: number;
  itemName: string;
  itemCost: string;
  itemCharge: string;
  stockQty: number;
}

export interface CarRecord {
  carId: number;
  carName: string;
  carColor: string;
}

// ---------------------------------------------------------------------------
// Services (main_service)
// ---------------------------------------------------------------------------

export function listServices(
  db: DatabaseSync,
  options?: { includeArchived?: boolean; search?: string }
): ServiceRecord[] {
  const includeArchived = options?.includeArchived ?? true;
  const search = options?.search?.trim() ?? "";

  const rows = db
    .prepare(
      `SELECT
         s.service_id,
         s.service_name,
         CAST(s.service_charge AS TEXT) AS service_charge,
         (SELECT COUNT(*) FROM main_sale ms WHERE ms.service_id = s.service_id) AS sale_count,
         CASE WHEN a.entity_id IS NOT NULL THEN 1 ELSE 0 END AS is_archived
       FROM main_service s
       LEFT JOIN app_archived_entity a
         ON a.entity_type = 'service' AND a.entity_id = s.service_id
       WHERE (? = 1 OR a.entity_id IS NULL)
         AND (? = '' OR s.service_name LIKE '%' || ? || '%')
       ORDER BY is_archived ASC, s.service_id ASC`
    )
    .all(includeArchived ? 1 : 0, search, search) as Array<{
    service_id: number;
    service_name: string;
    service_charge: string;
    sale_count: number;
    is_archived: number;
  }>;

  return rows.map((r) => ({
    serviceId: r.service_id,
    serviceName: r.service_name,
    serviceCharge: r.service_charge,
    saleCount: r.sale_count,
    isArchived: r.is_archived === 1,
  }));
}

export function getServiceById(db: DatabaseSync, serviceId: number): ServiceRecord | null {
  const r = db
    .prepare(
      `SELECT
         s.service_id,
         s.service_name,
         CAST(s.service_charge AS TEXT) AS service_charge,
         (SELECT COUNT(*) FROM main_sale ms WHERE ms.service_id = s.service_id) AS sale_count,
         CASE WHEN a.entity_id IS NOT NULL THEN 1 ELSE 0 END AS is_archived
       FROM main_service s
       LEFT JOIN app_archived_entity a
         ON a.entity_type = 'service' AND a.entity_id = s.service_id
       WHERE s.service_id = ?`
    )
    .get(serviceId) as
    | {
        service_id: number;
        service_name: string;
        service_charge: string;
        sale_count: number;
        is_archived: number;
      }
    | undefined;

  if (!r) return null;
  return {
    serviceId: r.service_id,
    serviceName: r.service_name,
    serviceCharge: r.service_charge,
    saleCount: r.sale_count,
    isArchived: r.is_archived === 1,
  };
}

export function createService(
  db: DatabaseSync,
  input: { serviceName: string; serviceCharge: string | number }
): number {
  const info = db
    .prepare("INSERT INTO main_service (service_name, service_charge) VALUES (?, ?)")
    .run(input.serviceName.trim(), toMoneyNumber(input.serviceCharge));
  return Number(info.lastInsertRowid);
}

export function updateService(
  db: DatabaseSync,
  serviceId: number,
  input: { serviceName: string; serviceCharge: string | number }
): void {
  db.prepare("UPDATE main_service SET service_name = ?, service_charge = ? WHERE service_id = ?").run(
    input.serviceName.trim(),
    toMoneyNumber(input.serviceCharge),
    serviceId
  );
}

export function deleteServiceSafe(
  db: DatabaseSync,
  serviceId: number
): { ok: true } | { ok: false; error: string; saleCount: number } {
  const row = db
    .prepare("SELECT COUNT(*) as c FROM main_sale WHERE service_id = ?")
    .get(serviceId) as { c: number };
  if (row.c > 0) {
    return {
      ok: false,
      saleCount: row.c,
      error: `Cannot delete this service because ${row.c} historical sale record(s) reference it. Deactivate it instead to preserve past financial statements.`,
    };
  }
  db.prepare("DELETE FROM app_archived_entity WHERE entity_type = 'service' AND entity_id = ?").run(
    serviceId
  );
  db.prepare("DELETE FROM main_service WHERE service_id = ?").run(serviceId);
  return { ok: true };
}

export function setServiceArchived(db: DatabaseSync, serviceId: number, archived: boolean): void {
  if (archived) {
    db.prepare(
      "INSERT OR IGNORE INTO app_archived_entity (entity_type, entity_id) VALUES ('service', ?)"
    ).run(serviceId);
  } else {
    db.prepare(
      "DELETE FROM app_archived_entity WHERE entity_type = 'service' AND entity_id = ?"
    ).run(serviceId);
  }
}

// ---------------------------------------------------------------------------
// Staff (main_stuff)
// ---------------------------------------------------------------------------

export function listStaff(
  db: DatabaseSync,
  options?: { includeArchived?: boolean; search?: string }
): StaffRecord[] {
  const includeArchived = options?.includeArchived ?? true;
  const search = options?.search?.trim() ?? "";

  const rows = db
    .prepare(
      `SELECT
         st.stuff_id,
         COALESCE(st.join_date, '') AS join_date,
         COALESCE(st.stuff_name, '') AS stuff_name,
         COALESCE(st.stuff_father, '') AS stuff_father,
         COALESCE(st.stuff_nid, '') AS stuff_nid,
         COALESCE(st.stuff_address, '') AS stuff_address,
         COALESCE(st.stuff_mobile, '') AS stuff_mobile,
         CAST(st.stuff_salary AS TEXT) AS stuff_salary,
         COALESCE(st.duty_days, 30) AS duty_days,
         (SELECT COUNT(*) FROM main_sale ms WHERE ms.stuff_id = st.stuff_id) AS sale_count,
         (SELECT COUNT(*) FROM main_salary sal WHERE sal.stuff_id = st.stuff_id) AS salary_count,
         CASE WHEN a.entity_id IS NOT NULL THEN 1 ELSE 0 END AS is_archived
       FROM main_stuff st
       LEFT JOIN app_archived_entity a
         ON a.entity_type = 'staff' AND a.entity_id = st.stuff_id
       WHERE (? = 1 OR a.entity_id IS NULL)
         AND (? = '' OR st.stuff_name LIKE '%' || ? || '%' OR COALESCE(st.stuff_mobile, '') LIKE '%' || ? || '%')
       ORDER BY is_archived ASC, st.stuff_id ASC`
    )
    .all(includeArchived ? 1 : 0, search, search, search) as Array<{
    stuff_id: number;
    join_date: string;
    stuff_name: string;
    stuff_father: string;
    stuff_nid: string;
    stuff_address: string;
    stuff_mobile: string;
    stuff_salary: string;
    duty_days: number;
    sale_count: number;
    salary_count: number;
    is_archived: number;
  }>;

  return rows.map((r) => ({
    staffId: r.stuff_id,
    joinDate: cleanLegacyNone(r.join_date),
    staffName: r.stuff_name,
    fatherName: cleanLegacyNone(r.stuff_father),
    nid: cleanLegacyNone(r.stuff_nid),
    address: cleanLegacyNone(r.stuff_address),
    mobile: cleanLegacyNone(r.stuff_mobile),
    monthlySalary: r.stuff_salary,
    dutyDays: r.duty_days,
    saleCount: r.sale_count,
    salaryCount: r.salary_count,
    isArchived: r.is_archived === 1,
  }));
}

export function getStaffById(db: DatabaseSync, staffId: number): StaffRecord | null {
  const r = db
    .prepare(
      `SELECT
         st.stuff_id,
         COALESCE(st.join_date, '') AS join_date,
         COALESCE(st.stuff_name, '') AS stuff_name,
         COALESCE(st.stuff_father, '') AS stuff_father,
         COALESCE(st.stuff_nid, '') AS stuff_nid,
         COALESCE(st.stuff_address, '') AS stuff_address,
         COALESCE(st.stuff_mobile, '') AS stuff_mobile,
         CAST(st.stuff_salary AS TEXT) AS stuff_salary,
         COALESCE(st.duty_days, 30) AS duty_days,
         (SELECT COUNT(*) FROM main_sale ms WHERE ms.stuff_id = st.stuff_id) AS sale_count,
         (SELECT COUNT(*) FROM main_salary sal WHERE sal.stuff_id = st.stuff_id) AS salary_count,
         CASE WHEN a.entity_id IS NOT NULL THEN 1 ELSE 0 END AS is_archived
       FROM main_stuff st
       LEFT JOIN app_archived_entity a
         ON a.entity_type = 'staff' AND a.entity_id = st.stuff_id
       WHERE st.stuff_id = ?`
    )
    .get(staffId) as
    | {
        stuff_id: number;
        join_date: string;
        stuff_name: string;
        stuff_father: string;
        stuff_nid: string;
        stuff_address: string;
        stuff_mobile: string;
        stuff_salary: string;
        duty_days: number;
        sale_count: number;
        salary_count: number;
        is_archived: number;
      }
    | undefined;

  if (!r) return null;
  return {
    staffId: r.stuff_id,
    joinDate: cleanLegacyNone(r.join_date),
    staffName: r.stuff_name,
    fatherName: cleanLegacyNone(r.stuff_father),
    nid: cleanLegacyNone(r.stuff_nid),
    address: cleanLegacyNone(r.stuff_address),
    mobile: cleanLegacyNone(r.stuff_mobile),
    monthlySalary: r.stuff_salary,
    dutyDays: r.duty_days,
    saleCount: r.sale_count,
    salaryCount: r.salary_count,
    isArchived: r.is_archived === 1,
  };
}

export interface StaffMutationInput {
  joinDate: string;
  staffName: string;
  fatherName: string;
  nid: string;
  address: string;
  mobile: string;
  monthlySalary: string | number;
  dutyDays: number;
}

export function createStaff(db: DatabaseSync, input: StaffMutationInput): number {
  const info = db
    .prepare(
      `INSERT INTO main_stuff
         (join_date, stuff_name, stuff_father, stuff_nid, stuff_address, stuff_mobile, stuff_salary, duty_days)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.joinDate.trim(),
      input.staffName.trim(),
      input.fatherName.trim(),
      input.nid.trim(),
      input.address.trim(),
      input.mobile.trim(),
      toMoneyNumber(input.monthlySalary),
      input.dutyDays
    );
  return Number(info.lastInsertRowid);
}

export function updateStaff(db: DatabaseSync, staffId: number, input: StaffMutationInput): void {
  db.prepare(
    `UPDATE main_stuff
     SET join_date = ?, stuff_name = ?, stuff_father = ?, stuff_nid = ?,
         stuff_address = ?, stuff_mobile = ?, stuff_salary = ?, duty_days = ?
     WHERE stuff_id = ?`
  ).run(
    input.joinDate.trim(),
    input.staffName.trim(),
    input.fatherName.trim(),
    input.nid.trim(),
    input.address.trim(),
    input.mobile.trim(),
    toMoneyNumber(input.monthlySalary),
    input.dutyDays,
    staffId
  );
}

export function deleteStaffSafe(
  db: DatabaseSync,
  staffId: number
): { ok: true } | { ok: false; error: string; saleCount: number; salaryCount: number } {
  const saleCount = (
    db.prepare("SELECT COUNT(*) as c FROM main_sale WHERE stuff_id = ?").get(staffId) as { c: number }
  ).c;
  const salaryCount = (
    db.prepare("SELECT COUNT(*) as c FROM main_salary WHERE stuff_id = ?").get(staffId) as {
      c: number;
    }
  ).c;

  if (saleCount > 0 || salaryCount > 0) {
    return {
      ok: false,
      saleCount,
      salaryCount,
      error: `Cannot delete this staff member because ${saleCount} sale(s) and ${salaryCount} salary payment(s) depend on them. Deactivate instead to protect historical profit statements.`,
    };
  }

  db.prepare("DELETE FROM app_archived_entity WHERE entity_type = 'staff' AND entity_id = ?").run(
    staffId
  );
  db.prepare("DELETE FROM main_stuff WHERE stuff_id = ?").run(staffId);
  return { ok: true };
}

export function setStaffArchived(db: DatabaseSync, staffId: number, archived: boolean): void {
  if (archived) {
    db.prepare(
      "INSERT OR IGNORE INTO app_archived_entity (entity_type, entity_id) VALUES ('staff', ?)"
    ).run(staffId);
  } else {
    db.prepare(
      "DELETE FROM app_archived_entity WHERE entity_type = 'staff' AND entity_id = ?"
    ).run(staffId);
  }
}

// ---------------------------------------------------------------------------
// Items (main_item + main_stock)
// ---------------------------------------------------------------------------

export function listItems(db: DatabaseSync, search = ""): ItemRecord[] {
  const q = search.trim();
  const rows = db
    .prepare(
      `SELECT
         i.item_id,
         i.item_name,
         CAST(i.item_cost AS TEXT) AS item_cost,
         CAST(i.item_charge AS TEXT) AS item_charge,
         COALESCE((SELECT SUM(st.qty) FROM main_stock st WHERE st.item_id = i.item_id), 0) AS stock_qty
       FROM main_item i
       WHERE (? = '' OR i.item_name LIKE '%' || ? || '%')
       ORDER BY i.item_id DESC`
    )
    .all(q, q) as Array<{
    item_id: number;
    item_name: string;
    item_cost: string;
    item_charge: string;
    stock_qty: number;
  }>;

  return rows.map((r) => ({
    itemId: r.item_id,
    itemName: r.item_name,
    itemCost: r.item_cost,
    itemCharge: r.item_charge,
    stockQty: r.stock_qty,
  }));
}

export function getItemById(db: DatabaseSync, itemId: number): ItemRecord | null {
  const r = db
    .prepare(
      `SELECT
         i.item_id,
         i.item_name,
         CAST(i.item_cost AS TEXT) AS item_cost,
         CAST(i.item_charge AS TEXT) AS item_charge,
         COALESCE((SELECT SUM(st.qty) FROM main_stock st WHERE st.item_id = i.item_id), 0) AS stock_qty
       FROM main_item i
       WHERE i.item_id = ?`
    )
    .get(itemId) as
    | {
        item_id: number;
        item_name: string;
        item_cost: string;
        item_charge: string;
        stock_qty: number;
      }
    | undefined;

  if (!r) return null;
  return {
    itemId: r.item_id,
    itemName: r.item_name,
    itemCost: r.item_cost,
    itemCharge: r.item_charge,
    stockQty: r.stock_qty,
  };
}

export function createItem(
  db: DatabaseSync,
  input: { itemName: string; itemCost: string | number; itemCharge: string | number }
): number {
  return runTransaction(db, () => {
    const info = db
      .prepare("INSERT INTO main_item (item_name, item_cost, item_charge) VALUES (?, ?, ?)")
      .run(
        input.itemName.trim(),
        toMoneyNumber(input.itemCost),
        toMoneyNumber(input.itemCharge)
      );
    const itemId = Number(info.lastInsertRowid);
    // Match Django behavior: creating an item automatically initializes its stock row at qty 0.
    db.prepare("INSERT INTO main_stock (item_id, qty) VALUES (?, 0)").run(itemId);
    return itemId;
  });
}

export function updateItem(
  db: DatabaseSync,
  itemId: number,
  input: { itemName: string; itemCost: string | number; itemCharge: string | number }
): void {
  db.prepare(
    "UPDATE main_item SET item_name = ?, item_cost = ?, item_charge = ? WHERE item_id = ?"
  ).run(
    input.itemName.trim(),
    toMoneyNumber(input.itemCost),
    toMoneyNumber(input.itemCharge),
    itemId
  );
}

export function deleteItem(db: DatabaseSync, itemId: number): void {
  runTransaction(db, () => {
    db.prepare("DELETE FROM main_stock WHERE item_id = ?").run(itemId);
    db.prepare("DELETE FROM main_item WHERE item_id = ?").run(itemId);
  });
}

// ---------------------------------------------------------------------------
// Cars (main_car)
// ---------------------------------------------------------------------------

export function listCars(db: DatabaseSync, search = ""): CarRecord[] {
  const q = search.trim();
  const rows = db
    .prepare(
      `SELECT car_id, car_name, car_color
       FROM main_car
       WHERE (? = '' OR car_name LIKE '%' || ? || '%' OR car_color LIKE '%' || ? || '%')
       ORDER BY car_id DESC`
    )
    .all(q, q, q) as Array<{ car_id: number; car_name: string; car_color: string }>;

  return rows.map((r) => ({
    carId: r.car_id,
    carName: r.car_name,
    carColor: r.car_color,
  }));
}

export function getCarById(db: DatabaseSync, carId: number): CarRecord | null {
  const r = db
    .prepare("SELECT car_id, car_name, car_color FROM main_car WHERE car_id = ?")
    .get(carId) as { car_id: number; car_name: string; car_color: string } | undefined;
  if (!r) return null;
  return { carId: r.car_id, carName: r.car_name, carColor: r.car_color };
}

export function createCar(db: DatabaseSync, input: { carName: string; carColor: string }): number {
  const info = db
    .prepare("INSERT INTO main_car (car_name, car_color) VALUES (?, ?)")
    .run(input.carName.trim(), input.carColor.trim());
  return Number(info.lastInsertRowid);
}

export function updateCar(
  db: DatabaseSync,
  carId: number,
  input: { carName: string; carColor: string }
): void {
  db.prepare("UPDATE main_car SET car_name = ?, car_color = ? WHERE car_id = ?").run(
    input.carName.trim(),
    input.carColor.trim(),
    carId
  );
}

export function deleteCar(db: DatabaseSync, carId: number): void {
  db.prepare("DELETE FROM main_car WHERE car_id = ?").run(carId);
}

function cleanLegacyNone(value: string): string {
  return value.trim().toLowerCase() === "none" ? "" : value;
}
