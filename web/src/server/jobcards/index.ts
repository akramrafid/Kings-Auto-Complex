import type { DatabaseSync } from "node:sqlite";
import Decimal from "decimal.js";
import { runTransaction } from "@/lib/db";
import { toDecimal, toMoneyString } from "@/lib/money";

export interface JobcardCustomerRequestInput {
  slNo: number;
  request: string;
  category: string;
  charge: string;
}

export interface JobcardDiagnosisInput {
  slNo: number;
  diagnosisDetail: string;
  refBy?: string;
  diagnosedBy?: string;
}

export interface JobcardMaterialInput {
  slNo: number;
  materialDescription: string;
  materialQty: string;
  materialPrice: string;
  reqDescription: string;
  reqQty: string;
  reqSign: string;
}

export interface CreateJobcardInput {
  orderId?: number;
  orderDate: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  chassis: string;
  vehicle: string;
  modelYear: string;
  model: string;
  engine: string;
  reg: string;
  engineerName: string;
  technicianName: string;
  requests: JobcardCustomerRequestInput[];
  diagnoses: JobcardDiagnosisInput[];
  materials: JobcardMaterialInput[];
}

export interface JobcardSummary {
  orderId: number;
  orderDate: string;
  customerName: string;
  customerPhone: string;
  vehicle: string;
  reg: string;
  laborTotal: string;
}

export interface JobcardDetail {
  orderId: number;
  orderDate: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  chassis: string;
  vehicle: string;
  modelYear: string;
  model: string;
  engine: string;
  reg: string;
  engineerName: string;
  technicianName: string;
  requests: JobcardCustomerRequestInput[];
  diagnoses: JobcardDiagnosisInput[];
  materials: JobcardMaterialInput[];
  laborTotal: string;
  materialTotal: string;
}

export function getNextJobcardOrderId(db: DatabaseSync): number {
  const row = db.prepare("SELECT MAX(order_id) AS max_id FROM main_jobcard").get() as {
    max_id: number | null;
  };
  return (row.max_id ?? 0) + 1;
}

export function createJobcard(db: DatabaseSync, input: CreateJobcardInput): { orderId: number } {
  return runTransaction(db, () => {
    let orderId = input.orderId && input.orderId > 0 ? Math.floor(input.orderId) : getNextJobcardOrderId(db);

    // Ensure uniqueness if another card already claimed that order_id
    const exists = db.prepare("SELECT order_id FROM main_jobcard WHERE order_id = ?").get(orderId);
    if (exists) {
      orderId = getNextJobcardOrderId(db);
    }

    db.prepare(
      `INSERT INTO main_jobcard
         (order_id, order_date, customer_name, customer_address, customer_phone, chassis, vehicle, model_year, model, engine, reg)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      orderId,
      input.orderDate.trim(),
      input.customerName.trim(),
      input.customerAddress.trim(),
      input.customerPhone.trim(),
      input.chassis.trim(),
      input.vehicle.trim(),
      input.modelYear.trim(),
      input.model.trim(),
      input.engine.trim(),
      input.reg.trim()
    );

    const insertReq = db.prepare(
      `INSERT INTO main_customerrequest (sl_no, order_id_id, request, category, charge)
       VALUES (?, ?, ?, ?, ?)`
    );
    for (const r of input.requests) {
      if (!r.request.trim() && !r.category.trim() && !r.charge.trim()) continue;
      insertReq.run(r.slNo, orderId, r.request.trim(), r.category.trim(), r.charge.trim());
    }

    const insertDiag = db.prepare(
      `INSERT INTO main_diagnosis (sl_no, order_id_id, diagnosis_detail, ref_by, diagnosed_by, driver_signature)
       VALUES (?, ?, ?, ?, ?, NULL)`
    );
    for (const d of input.diagnoses) {
      if (!d.diagnosisDetail.trim()) continue;
      insertDiag.run(
        d.slNo,
        orderId,
        d.diagnosisDetail.trim(),
        d.refBy?.trim() || null,
        d.diagnosedBy?.trim() || null
      );
    }

    const insertMat = db.prepare(
      `INSERT INTO main_issuedemand
         (sl_no, order_id_id, material_description, material_qty, material_price, req_description, req_qty, req_sign)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const m of input.materials) {
      if (
        !m.materialDescription.trim() &&
        !m.materialQty.trim() &&
        !m.materialPrice.trim() &&
        !m.reqDescription.trim() &&
        !m.reqQty.trim() &&
        !m.reqSign.trim()
      ) {
        continue;
      }
      insertMat.run(
        m.slNo,
        orderId,
        m.materialDescription.trim(),
        m.materialQty.trim(),
        m.materialPrice.trim(),
        m.reqDescription.trim(),
        m.reqQty.trim(),
        m.reqSign.trim()
      );
    }

    db.prepare(
      "INSERT INTO main_issuedemandengineer (sl_no, order_id_id, engineer, technician) VALUES (NULL, ?, ?, ?)"
    ).run(orderId, input.engineerName.trim(), input.technicianName.trim());

    return { orderId };
  });
}

export function listJobcards(db: DatabaseSync, query = ""): JobcardSummary[] {
  const q = query.trim();
  const rows = db
    .prepare(
      `SELECT
         j.order_id,
         COALESCE(j.order_date, '') AS order_date,
         COALESCE(j.customer_name, '') AS customer_name,
         COALESCE(j.customer_phone, '') AS customer_phone,
         COALESCE(j.vehicle, '') AS vehicle,
         COALESCE(j.reg, '') AS reg
       FROM main_jobcard j
       WHERE (? = ''
         OR CAST(j.order_id AS TEXT) LIKE '%' || ? || '%'
         OR COALESCE(j.customer_name, '') LIKE '%' || ? || '%'
         OR COALESCE(j.customer_phone, '') LIKE '%' || ? || '%'
         OR COALESCE(j.reg, '') LIKE '%' || ? || '%')
       ORDER BY j.order_id DESC`
    )
    .all(q, q, q, q, q) as Array<{
    order_id: number;
    order_date: string;
    customer_name: string;
    customer_phone: string;
    vehicle: string;
    reg: string;
  }>;

  const chargeRows = db
    .prepare("SELECT order_id_id, charge FROM main_customerrequest")
    .all() as Array<{ order_id_id: number; charge: string | null }>;

  const laborByOrder = new Map<number, Decimal>();
  for (const c of chargeRows) {
    const prev = laborByOrder.get(c.order_id_id) ?? new Decimal(0);
    laborByOrder.set(c.order_id_id, prev.plus(toDecimal(c.charge)));
  }

  return rows.map((r) => ({
    orderId: r.order_id,
    orderDate: r.order_date,
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    vehicle: r.vehicle,
    reg: r.reg,
    laborTotal: toMoneyString(laborByOrder.get(r.order_id) ?? 0),
  }));
}

export function getJobcardDetail(db: DatabaseSync, orderId: number): JobcardDetail | null {
  const card = db
    .prepare("SELECT * FROM main_jobcard WHERE order_id = ?")
    .get(orderId) as
    | {
        order_id: number;
        order_date: string | null;
        customer_name: string | null;
        customer_address: string | null;
        customer_phone: string | null;
        chassis: string | null;
        vehicle: string | null;
        model_year: string | null;
        model: string | null;
        engine: string | null;
        reg: string | null;
      }
    | undefined;

  if (!card) return null;

  const reqRows = db
    .prepare("SELECT sl_no, request, category, charge FROM main_customerrequest WHERE order_id_id = ? ORDER BY sl_no ASC, id ASC")
    .all(orderId) as Array<{
    sl_no: number | null;
    request: string | null;
    category: string | null;
    charge: string | null;
  }>;

  const diagRows = db
    .prepare("SELECT sl_no, diagnosis_detail, ref_by, diagnosed_by FROM main_diagnosis WHERE order_id_id = ? ORDER BY sl_no ASC, id ASC")
    .all(orderId) as Array<{
    sl_no: number | null;
    diagnosis_detail: string | null;
    ref_by: string | null;
    diagnosed_by: string | null;
  }>;

  const matRows = db
    .prepare(
      `SELECT sl_no, material_description, material_qty, material_price, req_description, req_qty, req_sign
       FROM main_issuedemand WHERE order_id_id = ? ORDER BY sl_no ASC, id ASC`
    )
    .all(orderId) as Array<{
    sl_no: number | null;
    material_description: string | null;
    material_qty: string | null;
    material_price: string | null;
    req_description: string | null;
    req_qty: string | null;
    req_sign: string | null;
  }>;

  const eng = db
    .prepare("SELECT engineer, technician FROM main_issuedemandengineer WHERE order_id_id = ? LIMIT 1")
    .get(orderId) as { engineer: string | null; technician: string | null } | undefined;

  let laborTotal = new Decimal(0);
  const requests = reqRows.map((r, i) => {
    laborTotal = laborTotal.plus(toDecimal(r.charge));
    return {
      slNo: r.sl_no ?? i + 1,
      request: r.request ?? "",
      category: r.category ?? "",
      charge: r.charge ?? "",
    };
  });

  let materialTotal = new Decimal(0);
  const materials = matRows.map((m, i) => {
    materialTotal = materialTotal.plus(toDecimal(m.material_price));
    return {
      slNo: m.sl_no ?? i + 1,
      materialDescription: m.material_description ?? "",
      materialQty: m.material_qty ?? "",
      materialPrice: m.material_price ?? "",
      reqDescription: m.req_description ?? "",
      reqQty: m.req_qty ?? "",
      reqSign: m.req_sign ?? "",
    };
  });

  return {
    orderId: card.order_id,
    orderDate: card.order_date ?? "",
    customerName: card.customer_name ?? "",
    customerAddress: card.customer_address ?? "",
    customerPhone: card.customer_phone ?? "",
    chassis: card.chassis ?? "",
    vehicle: card.vehicle ?? "",
    modelYear: card.model_year ?? "",
    model: card.model ?? "",
    engine: card.engine ?? "",
    reg: card.reg ?? "",
    engineerName: eng?.engineer ?? "",
    technicianName: eng?.technician ?? "",
    requests,
    diagnoses: diagRows.map((d, i) => ({
      slNo: d.sl_no ?? i + 1,
      diagnosisDetail: d.diagnosis_detail ?? "",
      refBy: d.ref_by ?? "",
      diagnosedBy: d.diagnosed_by ?? "",
    })),
    materials,
    laborTotal: toMoneyString(laborTotal),
    materialTotal: toMoneyString(materialTotal),
  };
}

export function deleteJobcard(db: DatabaseSync, orderId: number): void {
  runTransaction(db, () => {
    db.prepare("DELETE FROM main_customerrequest WHERE order_id_id = ?").run(orderId);
    db.prepare("DELETE FROM main_diagnosis WHERE order_id_id = ?").run(orderId);
    db.prepare("DELETE FROM main_issuedemand WHERE order_id_id = ?").run(orderId);
    db.prepare("DELETE FROM main_issuedemandengineer WHERE order_id_id = ?").run(orderId);
    db.prepare("DELETE FROM main_jobcard WHERE order_id = ?").run(orderId);
  });
}
