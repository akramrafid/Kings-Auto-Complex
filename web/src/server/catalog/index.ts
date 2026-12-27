import { runTransaction, type Db, type Statement } from "@/lib/db";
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

export async function listServices(
  db: Db,
  options?: { includeArchived?: boolean; search?: string }
): Promise<ServiceRecord[]> {
  const includeArchived = options?.includeArchived ?? true;
  const search = options?.search?.trim() ?? "";

  const rows = await db.all<{
    service_id: number;
    service_name: string;
    service_charge: string;
    sale_count: number;
    is_archived: number;
  }>(
    `SELECT
       s.service_id,
       s.service_name,
       CAST(s.service_charge AS TEXT) AS service_charge,
       (SELECT COUNT(*) FROM main_sale ms WHERE ms.service_id = s.service_id OR EXISTS (SELECT 1 FROM app_sale_service asv WHERE asv.sale_id = ms.sale_id AND asv.service_id = s.service_id)) AS sale_count,
       CASE WHEN a.entity_id IS NOT NULL THEN 1 ELSE 0 END AS is_archived
     FROM main_service s
     LEFT JOIN app_archived_entity a
       ON a.entity_type = 'service' AND a.entity_id = s.service_id
     WHERE (? = 1 OR a.entity_id IS NULL)
       AND (? = '' OR s.service_name LIKE '%' || ? || '%')
     ORDER BY is_archived ASC, s.service_id ASC`,
    includeArchived ? 1 : 0,
    search,
    search
  );

  return rows.map((r) => ({
    serviceId: r.service_id,
    serviceName: r.service_name,
    serviceCharge: r.service_charge,
    saleCount: r.sale_count,
    isArchived: r.is_archived === 1,
  }));
}

export async function getServiceById(db: Db, serviceId: number): Promise<ServiceRecord | null> {
  const r = await db.get<{
    service_id: number;
    service_name: string;
    service_charge: string;
    sale_count: number;
    is_archived: number;
  }>(
    `SELECT
       s.service_id,
       s.service_name,
       CAST(s.service_charge AS TEXT) AS service_charge,
       (SELECT COUNT(*) FROM main_sale ms WHERE ms.service_id = s.service_id OR EXISTS (SELECT 1 FROM app_sale_service asv WHERE asv.sale_id = ms.sale_id AND asv.service_id = s.service_id)) AS sale_count,
       CASE WHEN a.entity_id IS NOT NULL THEN 1 ELSE 0 END AS is_archived
     FROM main_service s
     LEFT JOIN app_archived_entity a
       ON a.entity_type = 'service' AND a.entity_id = s.service_id
     WHERE s.service_id = ?`,
    serviceId
  );

  if (!r) return null;
  return {
    serviceId: r.service_id,
    serviceName: r.service_name,
    serviceCharge: r.service_charge,
    saleCount: r.sale_count,
    isArchived: r.is_archived === 1,
  };
}

export async function createService(
  db: Db,
  input: { serviceName: string; serviceCharge: string | number }
): Promise<number> {
  const info = await db.run(
    "INSERT INTO main_service (service_name, service_charge) VALUES (?, ?)",
    input.serviceName.trim(),
    toMoneyNumber(input.serviceCharge)
  );
  return info.lastInsertRowid;
}

export async function updateService(
  db: Db,
  serviceId: number,
  input: { serviceName: string; serviceCharge: string | number }
): Promise<void> {
  await db.run(
    "UPDATE main_service SET service_name = ?, service_charge = ? WHERE service_id = ?",
    input.serviceName.trim(),
    toMoneyNumber(input.serviceCharge),
    serviceId
  );
}

export async function deleteServiceSafe(
  db: Db,
  serviceId: number
): Promise<{ ok: true } | { ok: false; error: string; saleCount: number }> {
  return runTransaction(db, async (tx) => {
    const row = (await tx.get<{ c: number }>(
      `SELECT COUNT(*) as c FROM main_sale ms
       WHERE ms.service_id = ?
          OR EXISTS (SELECT 1 FROM app_sale_service asv WHERE asv.sale_id = ms.sale_id AND asv.service_id = ?)`,
      serviceId,
      serviceId
    )) ?? { c: 0 };
    if (row.c > 0) {
      return {
        ok: false as const,
        saleCount: row.c,
        error: `Cannot delete this service because ${row.c} historical sale record(s) reference it. Deactivate it instead to preserve past financial statements.`,
      };
    }
    await tx.batch([
      {
        sql: "DELETE FROM app_archived_entity WHERE entity_type = 'service' AND entity_id = ?",
        args: [serviceId],
      },
      { sql: "DELETE FROM main_service WHERE service_id = ?", args: [serviceId] },
    ]);
    return { ok: true as const };
  });
}

export async function setServiceArchived(
  db: Db,
  serviceId: number,
  archived: boolean
): Promise<void> {
  if (archived) {
    await db.run(
      "INSERT OR IGNORE INTO app_archived_entity (entity_type, entity_id) VALUES ('service', ?)",
      serviceId
    );
  } else {
    await db.run(
      "DELETE FROM app_archived_entity WHERE entity_type = 'service' AND entity_id = ?",
      serviceId
    );
  }
}

// ---------------------------------------------------------------------------
// Staff (main_stuff)
// ---------------------------------------------------------------------------

export async function listStaff(
  db: Db,
  options?: { includeArchived?: boolean; search?: string }
): Promise<StaffRecord[]> {
  const includeArchived = options?.includeArchived ?? true;
  const search = options?.search?.trim() ?? "";

  const rows = await db.all<{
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
  }>(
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
       (SELECT COUNT(*) FROM main_sale ms WHERE ms.stuff_id = st.stuff_id OR EXISTS (SELECT 1 FROM app_sale_staff ass WHERE ass.sale_id = ms.sale_id AND ass.stuff_id = st.stuff_id)) AS sale_count,
       (SELECT COUNT(*) FROM main_salary sal WHERE sal.stuff_id = st.stuff_id) AS salary_count,
       CASE WHEN a.entity_id IS NOT NULL THEN 1 ELSE 0 END AS is_archived
     FROM main_stuff st
     LEFT JOIN app_archived_entity a
       ON a.entity_type = 'staff' AND a.entity_id = st.stuff_id
     WHERE (? = 1 OR a.entity_id IS NULL)
       AND (? = '' OR st.stuff_name LIKE '%' || ? || '%' OR COALESCE(st.stuff_mobile, '') LIKE '%' || ? || '%')
     ORDER BY is_archived ASC, st.stuff_id ASC`,
    includeArchived ? 1 : 0,
    search,
    search,
    search
  );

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

export async function getStaffById(db: Db, staffId: number): Promise<StaffRecord | null> {
  const r = await db.get<{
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
  }>(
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
       (SELECT COUNT(*) FROM main_sale ms WHERE ms.stuff_id = st.stuff_id OR EXISTS (SELECT 1 FROM app_sale_staff ass WHERE ass.sale_id = ms.sale_id AND ass.stuff_id = st.stuff_id)) AS sale_count,
       (SELECT COUNT(*) FROM main_salary sal WHERE sal.stuff_id = st.stuff_id) AS salary_count,
       CASE WHEN a.entity_id IS NOT NULL THEN 1 ELSE 0 END AS is_archived
     FROM main_stuff st
     LEFT JOIN app_archived_entity a
       ON a.entity_type = 'staff' AND a.entity_id = st.stuff_id
     WHERE st.stuff_id = ?`,
    staffId
  );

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

export async function createStaff(db: Db, input: StaffMutationInput): Promise<number> {
  const info = await db.run(
    `INSERT INTO main_stuff
       (join_date, stuff_name, stuff_father, stuff_nid, stuff_address, stuff_mobile, stuff_salary, duty_days)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    input.joinDate.trim(),
    input.staffName.trim(),
    input.fatherName.trim(),
    input.nid.trim(),
    input.address.trim(),
    input.mobile.trim(),
    toMoneyNumber(input.monthlySalary),
    input.dutyDays
  );
  return info.lastInsertRowid;
}

export async function updateStaff(
  db: Db,
  staffId: number,
  input: StaffMutationInput
): Promise<void> {
  await db.run(
    `UPDATE main_stuff
     SET join_date = ?, stuff_name = ?, stuff_father = ?, stuff_nid = ?,
         stuff_address = ?, stuff_mobile = ?, stuff_salary = ?, duty_days = ?
     WHERE stuff_id = ?`,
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

export async function deleteStaffSafe(
  db: Db,
  staffId: number
): Promise<{ ok: true } | { ok: false; error: string; saleCount: number; salaryCount: number }> {
  return runTransaction(db, async (tx) => {
    const [saleRow, salaryRow] = await Promise.all([
      tx.get<{ c: number }>(
        `SELECT COUNT(*) as c FROM main_sale ms
         WHERE ms.stuff_id = ?
            OR EXISTS (SELECT 1 FROM app_sale_staff ass WHERE ass.sale_id = ms.sale_id AND ass.stuff_id = ?)`,
        staffId,
        staffId
      ),
      tx.get<{ c: number }>("SELECT COUNT(*) as c FROM main_salary WHERE stuff_id = ?", staffId),
    ]);
    const saleCount = saleRow?.c ?? 0;
    const salaryCount = salaryRow?.c ?? 0;

    if (saleCount > 0 || salaryCount > 0) {
      return {
        ok: false as const,
        saleCount,
        salaryCount,
        error: `Cannot delete this staff member because ${saleCount} sale(s) and ${salaryCount} salary payment(s) depend on them. Deactivate instead to protect historical profit statements.`,
      };
    }

    await tx.batch([
      {
        sql: "DELETE FROM app_archived_entity WHERE entity_type = 'staff' AND entity_id = ?",
        args: [staffId],
      },
      { sql: "DELETE FROM main_stuff WHERE stuff_id = ?", args: [staffId] },
    ]);
    return { ok: true as const };
  });
}

export async function setStaffArchived(db: Db, staffId: number, archived: boolean): Promise<void> {
  if (archived) {
    await db.run(
      "INSERT OR IGNORE INTO app_archived_entity (entity_type, entity_id) VALUES ('staff', ?)",
      staffId
    );
  } else {
    await db.run(
      "DELETE FROM app_archived_entity WHERE entity_type = 'staff' AND entity_id = ?",
      staffId
    );
  }
}

// ---------------------------------------------------------------------------
// Items (main_item + main_stock)
// ---------------------------------------------------------------------------

export async function listItems(db: Db, search = ""): Promise<ItemRecord[]> {
  const q = search.trim();
  const rows = await db.all<{
    item_id: number;
    item_name: string;
    item_cost: string;
    item_charge: string;
    stock_qty: number;
  }>(
    `SELECT
       i.item_id,
       i.item_name,
       CAST(i.item_cost AS TEXT) AS item_cost,
       CAST(i.item_charge AS TEXT) AS item_charge,
       COALESCE((SELECT SUM(st.qty) FROM main_stock st WHERE st.item_id = i.item_id), 0) AS stock_qty
     FROM main_item i
     WHERE (? = '' OR i.item_name LIKE '%' || ? || '%')
     ORDER BY i.item_id DESC`,
    q,
    q
  );

  return rows.map((r) => ({
    itemId: r.item_id,
    itemName: r.item_name,
    itemCost: r.item_cost,
    itemCharge: r.item_charge,
    stockQty: r.stock_qty,
  }));
}

export async function getItemById(db: Db, itemId: number): Promise<ItemRecord | null> {
  const r = await db.get<{
    item_id: number;
    item_name: string;
    item_cost: string;
    item_charge: string;
    stock_qty: number;
  }>(
    `SELECT
       i.item_id,
       i.item_name,
       CAST(i.item_cost AS TEXT) AS item_cost,
       CAST(i.item_charge AS TEXT) AS item_charge,
       COALESCE((SELECT SUM(st.qty) FROM main_stock st WHERE st.item_id = i.item_id), 0) AS stock_qty
     FROM main_item i
     WHERE i.item_id = ?`,
    itemId
  );

  if (!r) return null;
  return {
    itemId: r.item_id,
    itemName: r.item_name,
    itemCost: r.item_cost,
    itemCharge: r.item_charge,
    stockQty: r.stock_qty,
  };
}

export async function createItem(
  db: Db,
  input: { itemName: string; itemCost: string | number; itemCharge: string | number }
): Promise<number> {
  return runTransaction(db, async (tx) => {
    const info = await tx.run(
      "INSERT INTO main_item (item_name, item_cost, item_charge) VALUES (?, ?, ?)",
      input.itemName.trim(),
      toMoneyNumber(input.itemCost),
      toMoneyNumber(input.itemCharge)
    );
    const itemId = info.lastInsertRowid;
    // Match Django behavior: creating an item automatically initializes its stock row at qty 0.
    await tx.run("INSERT INTO main_stock (item_id, qty) VALUES (?, 0)", itemId);
    return itemId;
  });
}

export async function updateItem(
  db: Db,
  itemId: number,
  input: { itemName: string; itemCost: string | number; itemCharge: string | number }
): Promise<void> {
  await db.run(
    "UPDATE main_item SET item_name = ?, item_cost = ?, item_charge = ? WHERE item_id = ?",
    input.itemName.trim(),
    toMoneyNumber(input.itemCost),
    toMoneyNumber(input.itemCharge),
    itemId
  );
}

export async function deleteItem(db: Db, itemId: number): Promise<void> {
  await runTransaction(db, async (tx) => {
    await tx.run("DELETE FROM main_stock WHERE item_id = ?", itemId);
    await tx.run("DELETE FROM main_item WHERE item_id = ?", itemId);
  });
}

// ---------------------------------------------------------------------------
// Cars (main_car)
// ---------------------------------------------------------------------------

export async function listCars(db: Db, search = ""): Promise<CarRecord[]> {
  const q = search.trim();
  const rows = await db.all<{ car_id: number; car_name: string; car_color: string }>(
    `SELECT car_id, car_name, car_color
     FROM main_car
     WHERE (? = '' OR car_name LIKE '%' || ? || '%' OR car_color LIKE '%' || ? || '%')
     ORDER BY car_id DESC`,
    q,
    q,
    q
  );

  return rows.map((r) => ({
    carId: r.car_id,
    carName: r.car_name,
    carColor: r.car_color,
  }));
}

/** Each car name once, for suggestions on New Sale Memo. */
export async function listCarNames(db: Db): Promise<string[]> {
  const rows = await db.all<{ name: string }>(
    `SELECT MIN(TRIM(car_name)) AS name FROM main_car
     WHERE TRIM(car_name) <> '' GROUP BY LOWER(TRIM(car_name)) ORDER BY LOWER(TRIM(car_name))`
  );
  return rows.map((r) => r.name);
}

/** Adds the cars of a saved sale to the directory without a colour, each name only once in any letter case. */
export function rememberCarNames(names: string[]): Statement[] {
  return names
    .map((name) => name.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .map((name) => ({
      sql: `INSERT INTO main_car (car_name, car_color)
            SELECT ?, '' WHERE NOT EXISTS (SELECT 1 FROM main_car WHERE LOWER(TRIM(car_name)) = LOWER(?))`,
      args: [name, name],
    }));
}

export async function getCarById(db: Db, carId: number): Promise<CarRecord | null> {
  const r = await db.get<{ car_id: number; car_name: string; car_color: string }>(
    "SELECT car_id, car_name, car_color FROM main_car WHERE car_id = ?",
    carId
  );
  if (!r) return null;
  return { carId: r.car_id, carName: r.car_name, carColor: r.car_color };
}

export async function createCar(
  db: Db,
  input: { carName: string; carColor: string }
): Promise<number> {
  const info = await db.run(
    "INSERT INTO main_car (car_name, car_color) VALUES (?, ?)",
    input.carName.trim(),
    input.carColor.trim()
  );
  return info.lastInsertRowid;
}

export async function updateCar(
  db: Db,
  carId: number,
  input: { carName: string; carColor: string }
): Promise<void> {
  await db.run(
    "UPDATE main_car SET car_name = ?, car_color = ? WHERE car_id = ?",
    input.carName.trim(),
    input.carColor.trim(),
    carId
  );
}

export async function deleteCar(db: Db, carId: number): Promise<void> {
  await db.run("DELETE FROM main_car WHERE car_id = ?", carId);
}

function cleanLegacyNone(value: string): string {
  return value.trim().toLowerCase() === "none" ? "" : value;
}
