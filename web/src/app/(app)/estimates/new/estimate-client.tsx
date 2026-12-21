"use client";

import React, { useMemo, useRef, useState } from "react";
import Decimal from "decimal.js";
import { Plus, Printer, RotateCcw, Trash2 } from "@/components/ui/icons";
import { formatTaka, toDecimal } from "@/lib/money";
import { PrintLetterhead } from "@/components/ui/print-letterhead";

interface EstimateRow {
  uid: number;
  description: string;
  service: string;
  qty: string;
  taka: string;
}

function formatSlashDate(iso: string): string {
  const [y = "2026", m = "01", d = "01"] = iso.split("-");
  return `${d}/${m}/${y}`;
}

const blankRow = (uid: number): EstimateRow => ({ uid, description: "", service: "", qty: "1", taka: "" });

/** On paper, an amount reads like the totals below it, and an empty one stays blank. */
function PrintedAmount({ value }: { value: string }) {
  return <span className="hidden print:inline num">{toDecimal(value).isZero() ? "" : formatTaka(value)}</span>;
}

export function EstimateBuilderClient({ today }: { today: string }) {
  const uidRef = useRef(2);

  const [refNo, setRefNo] = useState("");
  const [dateStr, setDateStr] = useState(() => formatSlashDate(today));
  const [estimateNo, setEstimateNo] = useState("");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");

  const [chassisNo, setChassisNo] = useState("");
  const [vehicleName, setVehicleName] = useState("");
  const [modelYear, setModelYear] = useState("");
  const [model, setModel] = useState("");
  const [engineNo, setEngineNo] = useState("");
  const [vehicleReg, setVehicleReg] = useState("");

  const [engineerName, setEngineerName] = useState("");
  const [serviceAdvisor, setServiceAdvisor] = useState("");
  const [mobileNo, setMobileNo] = useState("");
  const [estimateCreatedBy, setEstimateCreatedBy] = useState("");
  const [technician, setTechnician] = useState("");
  const [refJobNo, setRefJobNo] = useState("");
  const [refEstNo, setRefEstNo] = useState("");
  const [mileage, setMileage] = useState("");
  const [remarks, setRemarks] = useState("");

  const [rows, setRows] = useState<EstimateRow[]>([blankRow(1)]);

  const totals = useMemo(() => {
    let serviceTotal = new Decimal(0);
    let amountTotal = new Decimal(0);
    for (const r of rows) {
      serviceTotal = serviceTotal.plus(toDecimal(r.service));
      amountTotal = amountTotal.plus(toDecimal(r.taka));
    }
    return {
      serviceTotal,
      amountTotal,
      combinedTotal: serviceTotal.plus(amountTotal),
    };
  }, [rows]);

  const addRow = () => {
    const uid = uidRef.current++;
    setRows((prev) => [...prev, blankRow(uid)]);
    window.setTimeout(() => {
      document.getElementById(`est-desc-${uid}`)?.focus();
    }, 10);
  };

  const resetAll = () => {
    setRefNo("");
    setDateStr(formatSlashDate(today));
    setEstimateNo("");
    setName("");
    setAddress("");
    setPhone("");
    setChassisNo("");
    setVehicleName("");
    setModelYear("");
    setModel("");
    setEngineNo("");
    setVehicleReg("");
    setEngineerName("");
    setServiceAdvisor("");
    setMobileNo("");
    setEstimateCreatedBy("");
    setTechnician("");
    setRefJobNo("");
    setRefEstNo("");
    setMileage("");
    setRemarks("");
    setRows([blankRow(uidRef.current++)]);
  };

  const autoGrow = (el: HTMLTextAreaElement) => {
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };

  return (
    <div className="space-y-4 print-sheet">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs" style={{ color: "var(--fg-muted)" }}>
          Browser-only quotation sheet (not saved to database). Press{" "}
          <kbd className="font-mono px-1.5 py-0.5 rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)]">
            Enter
          </kbd>{" "}
          in Taka to append a new line item.
        </p>
        <div className="flex items-center gap-2">
          <button type="button" onClick={resetAll} className="kac-btn kac-btn-secondary kac-btn-sm">
            <RotateCcw className="h-3.5 w-3.5" />
            Clear Sheet
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="kac-btn kac-btn-primary kac-btn-sm"
          >
            <Printer className="h-4 w-4" />
            Print A4 Estimate
          </button>
        </div>
      </div>

      <div className="kac-sheet p-5 sm:p-7 space-y-5">
        <PrintLetterhead documentTitle="ESTIMATE / QUOTATION" />

        {/* Header metadata block */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
          <div className="space-y-2">
            <FieldRow id="est-ref" label="Ref" value={refNo} onChange={setRefNo} />
            <FieldRow id="est-date" label="Date" value={dateStr} onChange={setDateStr} mono />
            <FieldRow id="est-no" label="Estimate No" value={estimateNo} onChange={setEstimateNo} mono />
            <FieldRow id="est-name" label="Name" value={name} onChange={setName} />
            <FieldRow id="est-addr" label="Address" value={address} onChange={setAddress} />
            <FieldRow id="est-phone" label="Phone" value={phone} onChange={setPhone} mono />
          </div>
          <div className="space-y-2">
            <FieldRow id="est-chassis" label="Chassis No" value={chassisNo} onChange={setChassisNo} mono />
            <FieldRow id="est-vehicle" label="Vehicle Name" value={vehicleName} onChange={setVehicleName} />
            <FieldRow id="est-year" label="Model Year" value={modelYear} onChange={setModelYear} mono />
            <FieldRow id="est-model" label="Model" value={model} onChange={setModel} />
            <FieldRow id="est-engine" label="Engine No" value={engineNo} onChange={setEngineNo} mono />
            <FieldRow id="est-reg" label="Vehicle Reg" value={vehicleReg} onChange={setVehicleReg} mono />
          </div>
        </div>

        {/* Estimate Line Items */}
        <div className="space-y-2">
          <div className="no-print flex justify-end">
            <button type="button" onClick={addRow} className="kac-btn kac-btn-secondary kac-btn-sm py-1 text-xs">
              <Plus className="h-3.5 w-3.5" />
              Add Line Item
            </button>
          </div>
          <div className="overflow-x-auto border" style={{ borderColor: "var(--border-subtle)" }}>
            <table className="kac-table table-fixed min-w-[680px] print:min-w-0">
              <colgroup>
                <col style={{ width: "64px" }} />
                <col />
                <col style={{ width: "140px" }} />
                <col style={{ width: "96px" }} />
                <col style={{ width: "148px" }} />
                <col className="no-print" style={{ width: "52px" }} />
              </colgroup>
              <thead>
                <tr>
                  <th className="text-center">SL NO.</th>
                  <th>Description</th>
                  <th className="text-right">Service</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right">Taka</th>
                  <th className="no-print" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <tr key={row.uid}>
                    <td className="text-center font-mono text-xs">{idx + 1}</td>
                    <td>
                      <label htmlFor={`est-desc-${row.uid}`} className="sr-only">
                        Line {idx + 1} Description
                      </label>
                      <textarea
                        id={`est-desc-${row.uid}`}
                        rows={1}
                        value={row.description}
                        placeholder="Enter service or parts description..."
                        onChange={(e) => {
                          autoGrow(e.currentTarget);
                          const val = e.target.value;
                          setRows((prev) =>
                            prev.map((r) => (r.uid === row.uid ? { ...r, description: val } : r))
                          );
                        }}
                        className="kac-textarea text-sm py-1.5 px-2 resize-none overflow-hidden min-h-9"
                      />
                    </td>
                    <td className="text-right">
                      <label htmlFor={`est-svc-${row.uid}`} className="sr-only">
                        Line {idx + 1} Service Charge
                      </label>
                      <input
                        id={`est-svc-${row.uid}`}
                        type="number"
                        step="0.01"
                        value={row.service}
                        placeholder="0.00"
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r) => (r.uid === row.uid ? { ...r, service: e.target.value } : r))
                          )
                        }
                        className="kac-input kac-input-compact num text-right print:hidden"
                      />
                      <PrintedAmount value={row.service} />
                    </td>
                    <td>
                      <label htmlFor={`est-qty-${row.uid}`} className="sr-only">
                        Line {idx + 1} Quantity
                      </label>
                      <input
                        id={`est-qty-${row.uid}`}
                        type="number"
                        value={row.qty}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r) => (r.uid === row.uid ? { ...r, qty: e.target.value } : r))
                          )
                        }
                        className="kac-input kac-input-compact num text-right"
                      />
                    </td>
                    <td className="text-right">
                      <label htmlFor={`est-taka-${row.uid}`} className="sr-only">
                        Line {idx + 1} Taka
                      </label>
                      <input
                        id={`est-taka-${row.uid}`}
                        type="number"
                        step="0.01"
                        value={row.taka}
                        placeholder="0.00"
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r) => (r.uid === row.uid ? { ...r, taka: e.target.value } : r))
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addRow();
                          }
                        }}
                        className="kac-input kac-input-compact num text-right font-semibold print:hidden"
                      />
                      <PrintedAmount value={row.taka} />
                    </td>
                    <td className="no-print text-center">
                      <button
                        type="button"
                        disabled={rows.length <= 1}
                        onClick={() => setRows((prev) => prev.filter((r) => r.uid !== row.uid))}
                        aria-label={`Delete estimate row ${idx + 1}`}
                        className="kac-btn kac-btn-danger kac-btn-sm p-1.5"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2} className="text-right">
                    Total (VAT not included)
                  </td>
                  <td aria-live="polite" className="text-right num">
                    {formatTaka(totals.serviceTotal)}
                  </td>
                  <td />
                  <td aria-live="polite" className="text-right num">
                    {formatTaka(totals.amountTotal)}
                  </td>
                  <td className="no-print" />
                </tr>
                <tr>
                  <td colSpan={4} className="text-right">
                    Combined Estimate Total (Service + Parts)
                  </td>
                  <td aria-live="polite" className="text-right num text-base">
                    {formatTaka(totals.combinedTotal)}
                  </td>
                  <td className="no-print" />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Footer advisor/engineer block */}
        <div
          className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t text-sm"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="space-y-2">
            <FieldRow id="est-eng" label="Engineer Name" value={engineerName} onChange={setEngineerName} />
            <FieldRow id="est-adv" label="Service Advisor" value={serviceAdvisor} onChange={setServiceAdvisor} />
            <FieldRow id="est-mob" label="Mobile No" value={mobileNo} onChange={setMobileNo} mono />
            <FieldRow
              id="est-by"
              label="Estimate Created By"
              value={estimateCreatedBy}
              onChange={setEstimateCreatedBy}
            />
          </div>
          <div className="space-y-2">
            <FieldRow id="est-tech" label="Technician" value={technician} onChange={setTechnician} />
            <FieldRow id="est-rjob" label="Ref. Job No" value={refJobNo} onChange={setRefJobNo} mono />
            <FieldRow id="est-rest" label="Ref. Est. #" value={refEstNo} onChange={setRefEstNo} mono />
            <FieldRow id="est-km" label="Mileage (KM)" value={mileage} onChange={setMileage} mono />
            <FieldRow id="est-rem" label="Remarks" value={remarks} onChange={setRemarks} />
          </div>
        </div>
      </div>
    </div>
  );
}

function FieldRow({
  id,
  label,
  value,
  onChange,
  mono,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  mono?: boolean;
}) {
  return (
    <div className="grid grid-cols-3 items-center gap-2">
      <label htmlFor={id} className="text-xs font-semibold" style={{ color: "var(--fg-secondary)" }}>
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`col-span-2 kac-input kac-input-compact ${mono ? "font-mono" : ""}`}
      />
    </div>
  );
}
