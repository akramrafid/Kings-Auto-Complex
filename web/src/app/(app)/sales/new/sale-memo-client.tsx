"use client";

import { useSave, useUnsavedWarning } from "@/lib/form-guards";
import { normalizeMobile } from "@/lib/mobile";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Decimal from "decimal.js";
import { Plus, Trash2, Check, UserCheck, Keyboard, Users, X } from "@/components/ui/icons";
import { CAR_COLORS, PAYMENT_STATUSES, type PaymentStatus } from "@/lib/constants";
import { formatTaka, percentOf, toDecimal } from "@/lib/money";
import { createSaleMemoAction } from "@/app/actions/sales";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";

interface StaffOption {
  staffId: number;
  staffName: string;
}

interface ServiceOption {
  serviceId: number;
  serviceName: string;
  serviceCharge: string;
}

interface MemoRowState {
  uid: number;
  staffId: string;
  extraStaffIds: string[];
  customerMobile: string;
  carName: string;
  color: string;
  customColor: string;
  isCustomColor: boolean;
  carReg: string;
  serviceId: string;
  grossTotal: string;
  discountPercent: string;
  amountPaid: string;
  paymentStatus: PaymentStatus;
  returningHint: { carName: string; color: string; carReg: string; lastVisitDate: string } | null;
}

function computeRow(row: MemoRowState) {
  const gross = Decimal.max(0, toDecimal(row.grossTotal));
  const discPct = Decimal.min(100, Decimal.max(0, toDecimal(row.discountPercent)));
  const discAmt = percentOf(gross, discPct);
  const netPayable = Decimal.max(0, gross.minus(discAmt).toDecimalPlaces(2));
  const paid = Decimal.max(0, toDecimal(row.amountPaid).toDecimalPlaces(2));
  const due = Decimal.max(0, netPayable.minus(paid).toDecimalPlaces(2));
  return { gross, discPct, discAmt, netPayable, paid, due };
}

export function SaleMemoClient({
  initialDate,
  nextMemoId,
  staff,
  services,
}: {
  initialDate: string;
  nextMemoId: number;
  staff: StaffOption[];
  services: ServiceOption[];
}) {
  const { toast } = useToast();
  const nextUidRef = useRef(2);
  const [saleDate, setSaleDate] = useState(initialDate);
  const [dirty, setDirty] = useState(false);
  const [invalidKeys, setInvalidKeys] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPending, save] = useSave();

  const makeBlankRow = useCallback(
    (uid: number): MemoRowState => ({
      uid,
      staffId: staff[0] ? String(staff[0].staffId) : "",
      extraStaffIds: [],
      customerMobile: "01",
      carName: "",
      color: "",
      customColor: "",
      isCustomColor: false,
      carReg: "",
      serviceId: "",
      grossTotal: "0",
      discountPercent: "0",
      amountPaid: "0",
      paymentStatus: "unpaid",
      returningHint: null,
    }),
    [staff]
  );

  const [rows, setRows] = useState<MemoRowState[]>(() => [makeBlankRow(1)]);

  // Start typing at once. The autofocus attribute is ignored here, because the page streams in.
  useEffect(() => document.getElementById("staff-1")?.focus(), []);

  // Warn before unloading with unsaved changes (SALE-07)
  useUnsavedWarning(dirty);

  const addRow = useCallback(() => {
    const uid = nextUidRef.current++;
    setRows((prev) => {
      // Carry forward vehicle & mobile from last row for rapid multi-service billing on same car
      const prevRow = prev[prev.length - 1];
      const base = makeBlankRow(uid);
      if (prevRow) {
        base.staffId = prevRow.staffId;
        base.extraStaffIds = [...prevRow.extraStaffIds];
        base.customerMobile = prevRow.customerMobile || "01";
        base.carName = prevRow.carName;
        base.color = prevRow.color;
        base.customColor = prevRow.customColor;
        base.isCustomColor = prevRow.isCustomColor;
        base.carReg = prevRow.carReg;
      }
      return [...prev, base];
    });
    setDirty(true);
    // The car is carried over, so the next thing to choose is the service
    window.setTimeout(() => document.getElementById(`svc-${uid}`)?.focus(), 10);
  }, [makeBlankRow]);

  const addBlankVehicleRow = useCallback(() => {
    const uid = nextUidRef.current++;
    setRows((prev) => [...prev, makeBlankRow(uid)]);
    setDirty(true);
    window.setTimeout(() => document.getElementById(`car-${uid}`)?.focus(), 10);
  }, [makeBlankRow]);

  const addServiceForVehicle = useCallback(
    (sourceUid: number, serviceId: string) => {
      if (!serviceId) return;
      const svc = services.find((s) => String(s.serviceId) === serviceId);
      if (!svc) return;

      const uid = nextUidRef.current++;
      setRows((prev) => {
        const idx = prev.findIndex((r) => r.uid === sourceUid);
        if (idx === -1) return prev;
        const src = prev[idx]!;
        const isPaidStatus = src.paymentStatus !== "unpaid";
        const charge = svc.serviceCharge;
        const paidStr = isPaidStatus ? toDecimal(charge).toDecimalPlaces(2).toFixed(2) : "0.00";

        // If the source row has no service selected yet, fill it directly instead of leaving an empty row
        if (!src.serviceId) {
          return prev.map((r) =>
            r.uid === sourceUid
              ? { ...r, serviceId, grossTotal: charge, amountPaid: paidStr }
              : r
          );
        }

        const nextRow: MemoRowState = {
          ...makeBlankRow(uid),
          staffId: src.staffId,
          extraStaffIds: [...src.extraStaffIds],
          customerMobile: src.customerMobile || "01",
          carName: src.carName,
          color: src.color,
          customColor: src.customColor,
          isCustomColor: src.isCustomColor,
          carReg: src.carReg,
          serviceId,
          grossTotal: charge,
          discountPercent: "0",
          amountPaid: paidStr,
          paymentStatus: src.paymentStatus,
        };
        return [...prev.slice(0, idx + 1), nextRow, ...prev.slice(idx + 1)];
      });
      setDirty(true);
    },
    [makeBlankRow, services]
  );

  const removeRow = (uid: number) => {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.uid !== uid)));
    setDirty(true);
  };

  const updateRow = (uid: number, updater: (r: MemoRowState) => MemoRowState) => {
    setRows((prev) => prev.map((r) => (r.uid === uid ? updater(r) : r)));
    setInvalidKeys((prev) => {
      if (prev.size === 0) return prev;
      const prefix = `${uid}:`;
      let changed = false;
      const next = new Set<string>();
      for (const k of prev) {
        if (k.startsWith(prefix)) {
          changed = true;
        } else {
          next.add(k);
        }
      }
      return changed ? next : prev;
    });
    setDirty(true);
  };

  const handleMobileChange = (uid: number, raw: string) => {
    const normalized = normalizeMobile(raw);
    updateRow(uid, (r) => ({ ...r, customerMobile: normalized, returningHint: null }));

    if (normalized.length === 11) {
      fetch(`/api/sales/lookup?mobile=${encodeURIComponent(normalized)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { match?: MemoRowState["returningHint"] } | null) => {
          if (data?.match) {
            setRows((prev) => // only if the number hasn't changed while we looked it up
              prev.map((r) => (r.uid === uid && r.customerMobile === normalized ? { ...r, returningHint: data.match ?? null } : r))
            );
          }
        })
        .catch(() => {
          // silent lookup failure
        });
    }
  };

  const handleServiceChange = (uid: number, serviceId: string) => {
    const svc = services.find((s) => String(s.serviceId) === serviceId);
    updateRow(uid, (r) => {
      const nextGross = svc ? svc.serviceCharge : r.grossTotal;
      const calc = computeRow({ ...r, grossTotal: nextGross });
      const isPaidStatus = r.paymentStatus !== "unpaid";
      return {
        ...r,
        serviceId,
        grossTotal: nextGross,
        amountPaid: isPaidStatus ? calc.netPayable.toFixed(2) : "0.00",
      };
    });
  };

  const handleGrossOrDiscountChange = (
    uid: number,
    patch: Partial<Pick<MemoRowState, "grossTotal" | "discountPercent">>
  ) => {
    updateRow(uid, (r) => {
      const merged = { ...r, ...patch };
      const calc = computeRow(merged);
      const isPaidStatus = merged.paymentStatus !== "unpaid";
      return {
        ...merged,
        amountPaid: isPaidStatus ? calc.netPayable.toFixed(2) : merged.amountPaid,
      };
    });
  };

  const handleStatusChange = (uid: number, status: PaymentStatus) => {
    updateRow(uid, (r) => {
      const calc = computeRow(r);
      if (status === "unpaid") {
        return { ...r, paymentStatus: status, amountPaid: "0.00" };
      }
      return { ...r, paymentStatus: status, amountPaid: calc.netPayable.toFixed(2) };
    });
  };

  const totals = useMemo(() => {
    let gross = new Decimal(0);
    let discount = new Decimal(0);
    let paid = new Decimal(0);
    let due = new Decimal(0);

    for (const r of rows) {
      const c = computeRow(r);
      gross = gross.plus(c.gross);
      discount = discount.plus(c.discAmt);
      paid = paid.plus(c.paid);
      due = due.plus(c.due);
    }

    return { gross, discount, paid, due };
  }, [rows]);

  const validateAndOpenConfirm = useCallback(() => {
    const bad = new Set<string>();
    let firstInvalidId: string | null = null;
    const markBad = (key: string, elementId: string) => {
      bad.add(key);
      if (!firstInvalidId) firstInvalidId = elementId;
    };

    if (!saleDate) markBad("saleDate", "sale-date");

    for (const r of rows) {
      if (!r.staffId) markBad(`${r.uid}:staffId`, `staff-${r.uid}`);
      if (r.customerMobile !== "01" && !/^01\d{9}$/.test(r.customerMobile)) {
        markBad(`${r.uid}:customerMobile`, `mobile-${r.uid}`);
      }
      if (!r.carName.trim()) markBad(`${r.uid}:carName`, `car-${r.uid}`);
      const resolvedColor = r.isCustomColor ? r.customColor.trim() : r.color.trim();
      if (!resolvedColor) markBad(`${r.uid}:color`, `color-${r.uid}`);
      if (!r.serviceId) markBad(`${r.uid}:serviceId`, `svc-${r.uid}`);
      const rawGross = toDecimal(r.grossTotal);
      if (rawGross.lt(0) || r.grossTotal.trim() === "") {
        markBad(`${r.uid}:grossTotal`, `gross-${r.uid}`);
      }
      const rawDisc = toDecimal(r.discountPercent);
      if (rawDisc.lt(0) || rawDisc.gt(100)) {
        markBad(`${r.uid}:discountPercent`, `disc-${r.uid}`);
      }
      const calc = computeRow(r);
      const rawPaid = toDecimal(r.amountPaid);
      if (rawPaid.lt(0) || rawPaid.gt(calc.netPayable)) {
        markBad(`${r.uid}:amountPaid`, `paid-${r.uid}`);
      }
    }

    setInvalidKeys(bad);
    if (bad.size > 0) {
      if (firstInvalidId) document.getElementById(firstInvalidId)?.focus();
      toast(
        "Complete all highlighted required fields (mobile must be 11 digits starting with 01 or left as 01; paid cannot exceed net payable).",
        "error"
      );
      return;
    }
    setConfirmOpen(true);
  }, [rows, saleDate, toast]);

  // Keyboard shortcuts: Alt+A adds row, Ctrl+Enter opens save confirmation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirmOpen || isPending) return;
      if (e.target instanceof Element && e.target.closest("dialog, [role='dialog']")) return;
      if (e.altKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        addRow();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        validateAndOpenConfirm();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [addRow, validateAndOpenConfirm, confirmOpen, isPending]);

  const handleConfirmSave = () => {
    save(async () => {
      setConfirmOpen(false);
      const payload = {
        saleDate,
        rows: rows.map((r) => {
          const staffIds = Array.from(
            new Set(
              [r.staffId, ...r.extraStaffIds]
                .map(Number)
                .filter((id) => Number.isInteger(id) && id > 0)
            )
          );
          return {
            staffId: staffIds[0] ?? Number(r.staffId),
            staffIds,
            customerMobile: r.customerMobile.trim(),
            carName: r.carName.trim(),
            color: (r.isCustomColor ? r.customColor : r.color).trim(),
            carReg: r.carReg.trim(),
            serviceId: Number(r.serviceId),
            grossTotal: Number(toDecimal(r.grossTotal).toFixed(2)),
            discountPercent: Number(toDecimal(r.discountPercent).toFixed(2)),
            amountPaid: Number(toDecimal(r.amountPaid).toFixed(2)),
            paymentStatus: r.paymentStatus,
          };
        }),
      };

      const res = await createSaleMemoAction(payload);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }

      setDirty(false);
      toast(
        `Memo #${res.memoId} saved · Paid ${formatTaka(res.grandPaid)}${
          toDecimal(res.grandDue).gt(0) ? ` · Due ${formatTaka(res.grandDue)}` : ""
        }`,
        "success"
      );
      return saleDate === initialDate ? "/sales?tab=today" : `/sales?tab=range&start=${saleDate}&end=${saleDate}`;
    });
  };

  return (
    <div className="space-y-4">
      {/* Memo Header Specification Bar */}
      <div className="kac-sheet p-4 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label
              htmlFor="sale-date"
              className="block text-xs font-semibold uppercase tracking-wider mb-1"
              style={{ color: "var(--fg-secondary)" }}
            >
              Sale Date
            </label>
            <input
              id="sale-date"
              type="date"
              value={saleDate}
              aria-invalid={invalidKeys.has("saleDate") || undefined}
              onChange={(e) => {
                setSaleDate(e.target.value);
                setInvalidKeys((prev) => {
                  if (!prev.has("saleDate")) return prev;
                  const next = new Set(prev);
                  next.delete("saleDate");
                  return next;
                });
                setDirty(true);
              }}
              className="kac-input kac-input-compact num w-44"
              required
            />
          </div>

          <div>
            <span
              className="block text-xs font-semibold uppercase tracking-wider mb-1"
              style={{ color: "var(--fg-secondary)" }}
            >
              Next Memo Number
            </span>
            <div
              className="h-9 px-3 rounded-[7px] border flex items-center gap-2 font-mono text-sm font-bold"
              style={{
                backgroundColor: "var(--gold-soft)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <span style={{ color: "var(--gold-text)" }}>#{nextMemoId}</span>
              <span className="text-[11px] font-sans font-medium" style={{ color: "var(--fg-secondary)" }}>
                Auto-locked on save
              </span>
            </div>
          </div>
        </div>

        <div
          className="hidden xl:flex items-center gap-3 text-xs"
          style={{ color: "var(--fg-muted)" }}
        >
          <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            <kbd className="font-mono px-1.5 py-0.5 rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)]">
              Alt+A
            </kbd>{" "}
            Add row
          </span>
          <span>
            <kbd className="font-mono px-1.5 py-0.5 rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)]">
              Ctrl+Enter
            </kbd>{" "}
            Save memo
          </span>
        </div>
      </div>

      {/* Multi-row Hairline Counter Entry Ledger (7 paired columns — zero truncation at 1366x768) */}
      <div className="kac-sheet overflow-hidden">
        <div className="overflow-x-auto">
          <table className="kac-table min-w-[980px]">
            <thead>
              <tr>
                <th className="w-10 text-center">SL</th>
                <th className="w-44">Staff &amp; Mobile *</th>
                <th className="w-60">Vehicle · Color · Reg</th>
                <th className="w-60">Service *</th>
                <th className="w-32 text-right">Total &amp; Disc %</th>
                <th className="w-32 text-right">Paid &amp; Due</th>
                <th className="w-36">Status &amp; Row</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                const calc = computeRow(row);
                const rowNum = index + 1;
                return (
                  <React.Fragment key={row.uid}>
                    <tr>
                      <td className="text-center font-mono text-sm font-bold align-top pt-3.5" style={{ color: "var(--fg-muted)" }}>
                        {rowNum}
                      </td>

                      {/* Col 2: Staff + 11-digit BD Mobile */}
                      <td className="align-top">
                        <div className="space-y-1.5">
                          <div>
                            <label htmlFor={`staff-${row.uid}`} className="sr-only">
                              Row {rowNum} Staff
                            </label>
                            <select
                              id={`staff-${row.uid}`}
                              value={row.staffId}
                              aria-invalid={invalidKeys.has(`${row.uid}:staffId`) || undefined}
                              onChange={(e) => {
                                const nextPrimary = e.target.value;
                                updateRow(row.uid, (r) => ({
                                  ...r,
                                  staffId: nextPrimary,
                                  extraStaffIds: r.extraStaffIds.filter((id) => id !== nextPrimary),
                                }));
                              }}
                              className="kac-select kac-select-compact"
                            >
                              <option value="">Select staff</option>
                              {staff.map((st) => (
                                <option key={st.staffId} value={st.staffId}>
                                  {st.staffName}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label htmlFor={`mobile-${row.uid}`} className="sr-only">
                              Row {rowNum} Customer Mobile
                            </label>
                            <input
                              id={`mobile-${row.uid}`}
                              type="text"
                              inputMode="numeric"
                              value={row.customerMobile}
                              aria-invalid={invalidKeys.has(`${row.uid}:customerMobile`) || undefined}
                              onChange={(e) => handleMobileChange(row.uid, e.target.value)}
                              onKeyDown={(e) => {
                                const input = e.currentTarget;
                                if (
                                  (e.key === "Backspace" &&
                                    (input.selectionStart ?? 0) <= 2 &&
                                    (input.selectionEnd ?? 0) <= 2) ||
                                  (e.key === "Delete" && (input.selectionStart ?? 0) < 2)
                                ) {
                                  e.preventDefault();
                                }
                              }}
                              className="kac-input kac-input-compact font-mono"
                              placeholder="01XXXXXXXXX"
                            />
                          </div>
                        </div>
                      </td>

                      {/* Col 3: Car Name + Color / Reg paired */}
                      <td className="align-top">
                        <div className="space-y-1.5">
                          <div>
                            <label htmlFor={`car-${row.uid}`} className="sr-only">
                              Row {rowNum} Car Name
                            </label>
                            <input
                              id={`car-${row.uid}`}
                              type="text"
                              value={row.carName}
                              aria-invalid={invalidKeys.has(`${row.uid}:carName`) || undefined}
                              onChange={(e) =>
                                updateRow(row.uid, (r) => ({ ...r, carName: e.target.value }))
                              }
                              className="kac-input kac-input-compact"
                              placeholder="Vehicle name (e.g. Noah)"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <div>
                              <label htmlFor={`color-${row.uid}`} className="sr-only">
                                Row {rowNum} Vehicle Color
                              </label>
                              {!row.isCustomColor ? (
                                <select
                                  id={`color-${row.uid}`}
                                  value={row.color}
                                  aria-invalid={invalidKeys.has(`${row.uid}:color`) || undefined}
                                  onChange={(e) => {
                                    if (e.target.value === "__custom__") {
                                      updateRow(row.uid, (r) => ({
                                        ...r,
                                        isCustomColor: true,
                                        color: "",
                                        customColor: "",
                                      }));
                                    } else {
                                      updateRow(row.uid, (r) => ({ ...r, color: e.target.value }));
                                    }
                                  }}
                                  className="kac-select kac-select-compact"
                                >
                                  <option value="">Color *</option>
                                  {CAR_COLORS.map((c) => (
                                    <option key={c.value} value={c.value}>
                                      {c.label}
                                    </option>
                                  ))}
                                  <option value="__custom__">+ Custom...</option>
                                </select>
                              ) : (
                                <div className="flex items-center gap-1">
                                  <input
                                    id={`color-${row.uid}`}
                                    type="text"
                                    value={row.customColor}
                                    aria-invalid={invalidKeys.has(`${row.uid}:color`) || undefined}
                                    onChange={(e) =>
                                      updateRow(row.uid, (r) => ({
                                        ...r,
                                        customColor: e.target.value,
                                      }))
                                    }
                                    placeholder="Custom"
                                    className="kac-input kac-input-compact"
                                    autoFocus
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateRow(row.uid, (r) => ({
                                        ...r,
                                        isCustomColor: false,
                                        customColor: "",
                                      }))
                                    }
                                    aria-label="Back to color presets"
                                    title="Back to color presets"
                                    className="text-xs min-w-7 px-1.5 h-9 rounded-[3px] border border-[var(--border-strong)] cursor-pointer"
                                  >
                                    ×
                                  </button>
                                </div>
                              )}
                            </div>
                            <div>
                              <label htmlFor={`reg-${row.uid}`} className="sr-only">
                                Row {rowNum} Car Registration
                              </label>
                              <input
                                id={`reg-${row.uid}`}
                                type="text"
                                value={row.carReg}
                                onChange={(e) =>
                                  updateRow(row.uid, (r) => ({ ...r, carReg: e.target.value }))
                                }
                                className="kac-input kac-input-compact font-mono"
                                placeholder="Reg (opt)"
                              />
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Col 4: Service */}
                      <td className="align-top">
                        <label htmlFor={`svc-${row.uid}`} className="sr-only">
                          Row {rowNum} Service
                        </label>
                        <select
                          id={`svc-${row.uid}`}
                          value={row.serviceId}
                          aria-invalid={invalidKeys.has(`${row.uid}:serviceId`) || undefined}
                          onChange={(e) => handleServiceChange(row.uid, e.target.value)}
                          className="kac-select kac-select-compact"
                        >
                          <option value="">Select service</option>
                          {services.map((svc) => (
                            <option key={svc.serviceId} value={svc.serviceId}>
                              {svc.serviceName} ({formatTaka(svc.serviceCharge)})
                            </option>
                          ))}
                        </select>
                        <div className="mt-1.5 text-[11px] num" style={{ color: "var(--fg-muted)" }}>
                          Net payable: <strong style={{ color: "var(--fg-primary)" }}>{formatTaka(calc.netPayable)}</strong>
                        </div>
                      </td>

                      {/* Col 5: Gross Total + Discount % */}
                      <td className="align-top">
                        <div className="space-y-1.5">
                          <div className="relative">
                            <label htmlFor={`gross-${row.uid}`} className="sr-only">
                              Row {rowNum} Gross Total
                            </label>
                            <input
                              id={`gross-${row.uid}`}
                              type="number"
                              min="0"
                              step="0.01"
                              value={row.grossTotal}
                              aria-invalid={invalidKeys.has(`${row.uid}:grossTotal`) || undefined}
                              onChange={(e) =>
                                handleGrossOrDiscountChange(row.uid, { grossTotal: e.target.value })
                              }
                              className="kac-input kac-input-compact num text-right font-medium"
                              placeholder="Total ৳"
                            />
                          </div>
                          <div className="flex items-center gap-1.5">
                            <label
                              htmlFor={`disc-${row.uid}`}
                              className="text-[11px] font-semibold shrink-0"
                              style={{ color: "var(--fg-muted)" }}
                            >
                              Disc%
                            </label>
                            <input
                              id={`disc-${row.uid}`}
                              type="number"
                              min="0"
                              max="100"
                              step="0.5"
                              value={row.discountPercent}
                              aria-invalid={invalidKeys.has(`${row.uid}:discountPercent`) || undefined}
                              onChange={(e) =>
                                handleGrossOrDiscountChange(row.uid, {
                                  discountPercent: e.target.value,
                                })
                              }
                              className="kac-input kac-input-compact num text-right"
                            />
                          </div>
                        </div>
                      </td>

                      {/* Col 6: Paid Now + Live Due */}
                      <td className="align-top">
                        <div className="space-y-1.5">
                          <div>
                            <label htmlFor={`paid-${row.uid}`} className="sr-only">
                              Row {rowNum} Amount Paid
                            </label>
                            <input
                              id={`paid-${row.uid}`}
                              type="number"
                              min="0"
                              step="0.01"
                              value={row.amountPaid}
                              aria-invalid={invalidKeys.has(`${row.uid}:amountPaid`) || undefined}
                              onChange={(e) =>
                                updateRow(row.uid, (r) => ({ ...r, amountPaid: e.target.value }))
                              }
                              className="kac-input kac-input-compact num text-right font-bold"
                            />
                          </div>
                          <div className="flex items-center justify-between text-xs num px-0.5 pt-1">
                            <span style={{ color: "var(--fg-muted)" }}>Due</span>
                            <span
                              className="font-bold"
                              style={{
                                color: calc.due.gt(0)
                                  ? "var(--status-unpaid-fg)"
                                  : "var(--fg-muted)",
                              }}
                            >
                              {formatTaka(calc.due)}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Col 7: Payment Status + Remove */}
                      <td className="align-top">
                        <div className="space-y-1.5">
                          <div>
                            <label htmlFor={`status-${row.uid}`} className="sr-only">
                              Row {rowNum} Payment Status
                            </label>
                            <select
                              id={`status-${row.uid}`}
                              value={row.paymentStatus}
                              onChange={(e) =>
                                handleStatusChange(row.uid, e.target.value as PaymentStatus)
                              }
                              className="kac-select kac-select-compact font-semibold"
                            >
                              {PAYMENT_STATUSES.map((st) => (
                                <option key={st.value} value={st.value}>
                                  {st.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => removeRow(row.uid)}
                              disabled={rows.length <= 1}
                              aria-label={`Remove row ${rowNum}`}
                              className="kac-btn kac-btn-danger kac-btn-sm py-1 px-2 text-xs"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Remove
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                    {staff.length > 1 || services.length > 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-2 pl-12 pr-4"
                          style={{
                            backgroundColor: "var(--bg-subtle)",
                            borderTop: "1px dashed var(--border-subtle)",
                          }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
                            {staff.length > 1 ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className="inline-flex items-center gap-1.5 font-semibold"
                                  style={{ color: "var(--fg-secondary)" }}
                                >
                                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                                  Co-staff:
                                </span>
                                {row.extraStaffIds.map((extraId) => {
                                  const member = staff.find((st) => String(st.staffId) === extraId);
                                  if (!member) return null;
                                  return (
                                    <span
                                      key={extraId}
                                      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold"
                                      style={{
                                        backgroundColor: "var(--bg-surface)",
                                        borderColor: "var(--border-strong)",
                                        color: "var(--fg-primary)",
                                      }}
                                    >
                                      <span>{member.staffName}</span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          updateRow(row.uid, (r) => ({
                                            ...r,
                                            extraStaffIds: r.extraStaffIds.filter((id) => id !== extraId),
                                          }));
                                          window.setTimeout(() => document.getElementById(`costaff-${row.uid}`)?.focus(), 0);
                                        }}
                                        aria-label={`Remove ${member.staffName} from row ${rowNum}`}
                                        className="inline-flex items-center justify-center rounded-full h-6 w-6 -mr-1 hover:opacity-75 cursor-pointer"
                                        style={{ color: "var(--fg-muted)" }}
                                      >
                                        <X className="h-3 w-3" />
                                      </button>
                                    </span>
                                  );
                                })}
                                {(() => {
                                  const taken = new Set([row.staffId, ...row.extraStaffIds]);
                                  const available = staff.filter((st) => !taken.has(String(st.staffId)));
                                  if (available.length === 0) {
                                    return (
                                      <span style={{ color: "var(--fg-muted)" }}>
                                        All active staff assigned
                                      </span>
                                    );
                                  }
                                  return (
                                    <>
                                      <label htmlFor={`costaff-${row.uid}`} className="sr-only">
                                        Row {rowNum} Add Co-Staff
                                      </label>
                                      <select
                                        id={`costaff-${row.uid}`}
                                        value=""
                                        onChange={(e) => {
                                          const nextId = e.target.value;
                                          if (!nextId) return;
                                          updateRow(row.uid, (r) =>
                                            r.staffId === nextId || r.extraStaffIds.includes(nextId)
                                              ? r
                                              : { ...r, extraStaffIds: [...r.extraStaffIds, nextId] }
                                          );
                                        }}
                                        className="kac-select kac-select-compact h-7 py-0 text-xs w-44"
                                      >
                                        <option value="">+ Add co-staff...</option>
                                        {available.map((st) => (
                                          <option key={st.staffId} value={st.staffId}>
                                            {st.staffName}
                                          </option>
                                        ))}
                                      </select>
                                    </>
                                  );
                                })()}
                                {row.extraStaffIds.length > 0 ? (
                                  <span
                                    className="text-[11px] font-medium"
                                    style={{ color: "var(--fg-muted)" }}
                                  >
                                    {row.extraStaffIds.length + 1} staff assigned to this service
                                  </span>
                                ) : null}
                              </div>
                            ) : null}

                            {services.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-2 ml-auto">
                                <span
                                  className="inline-flex items-center gap-1 font-semibold"
                                  style={{ color: "var(--fg-secondary)" }}
                                >
                                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                  More services:
                                </span>
                                <label htmlFor={`addsvc-${row.uid}`} className="sr-only">
                                  Row {rowNum} Add Another Service For This Vehicle
                                </label>
                                <select
                                  id={`addsvc-${row.uid}`}
                                  value=""
                                  onChange={(e) => {
                                    const nextSvc = e.target.value;
                                    if (!nextSvc) return;
                                    addServiceForVehicle(row.uid, nextSvc);
                                  }}
                                  className="kac-select kac-select-compact h-7 py-0 text-xs w-56"
                                >
                                  <option value="">+ Add another service (same car)...</option>
                                  {services.map((svc) => (
                                    <option key={svc.serviceId} value={svc.serviceId}>
                                      {svc.serviceName} ({formatTaka(svc.serviceCharge)})
                                    </option>
                                  ))}
                                </select>
                              </div>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                    {row.returningHint ? (
                      <tr>
                        <td colSpan={7} className="py-1.5 px-4" style={{ backgroundColor: "var(--gold-soft)" }}>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: "var(--gold-text)" }}>
                              <UserCheck className="h-3.5 w-3.5" />
                              Returning customer matched: <strong>{row.returningHint.carName}</strong>
                              {row.returningHint.color ? ` (${row.returningHint.color})` : ""}
                              {row.returningHint.carReg ? ` · Reg ${row.returningHint.carReg}` : ""}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const hint = row.returningHint;
                                if (!hint) return;
                                const isPreset = CAR_COLORS.some(
                                  (c) => c.value === hint.color.toLowerCase()
                                );
                                updateRow(row.uid, (r) => ({
                                  ...r,
                                  carName: hint.carName,
                                  carReg: hint.carReg,
                                  color: isPreset ? hint.color.toLowerCase() : "",
                                  customColor: isPreset ? "" : hint.color,
                                  isCustomColor: !isPreset && Boolean(hint.color),
                                  returningHint: null,
                                }));
                              }}
                              className="kac-btn kac-btn-primary kac-btn-sm py-1 px-2.5 text-xs"
                            >
                              Fill Vehicle Details
                            </button>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Reversed Obsidian Settlement Plate */}
        <div
          className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 border-t"
          style={{
            background:
              "radial-gradient(ellipse 42% 110% at 96% 50%, rgba(240, 190, 40, 0.14), transparent 72%), linear-gradient(155deg, #16181c 0%, #0e0f12 65%, #12110e 100%)",
            color: "var(--rail-fg)",
            borderColor: "var(--rail-border)",
          }}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={addRow}
              title="Add another service row for the same vehicle (Alt+A)"
              className="kac-btn kac-btn-sm"
              style={{
                backgroundColor: "var(--rail-hover)",
                color: "var(--rail-fg)",
                borderColor: "var(--rail-border)",
              }}
            >
              <Plus className="h-4 w-4" />
              Add Row
            </button>
            <button
              type="button"
              onClick={addBlankVehicleRow}
              title="Add a fresh row for a different vehicle"
              className="kac-btn kac-btn-sm"
              style={{
                backgroundColor: "transparent",
                color: "var(--rail-muted)",
                borderColor: "var(--rail-border)",
              }}
            >
              + New Vehicle
            </button>
            <span className="text-xs font-mono" style={{ color: "var(--rail-muted)" }}>
              {rows.length} service{rows.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-6 ml-auto">
            <div aria-live="polite" className="flex flex-wrap items-center gap-6">
              <div className="text-right">
                <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--rail-muted)" }}>
                  Gross / Discount
                </div>
                <div className="num text-xs font-medium text-[#D5D3CB]">
                  {formatTaka(totals.gross)}
                  {totals.discount.gt(0) ? ` (−${formatTaka(totals.discount)})` : ""}
                </div>
              </div>

              {totals.due.gt(0) ? (
                <div className="text-right">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#FCA5A5]">
                    Total Due
                  </div>
                  <div className="num text-sm font-bold text-[#FCA5A5]">
                    {formatTaka(totals.due)}
                  </div>
                </div>
              ) : null}

              <div className="text-right sm:pl-4 sm:border-l border-[#2a2d34]">
                <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--gold-fill)" }}>
                  Grand Total Paid
                </div>
                <div className="num text-2xl font-bold tracking-tight text-white">
                  {formatTaka(totals.paid)}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={validateAndOpenConfirm}
              disabled={isPending}
              className="kac-btn kac-btn-primary py-2.5 px-5"
            >
              <Check className="h-4 w-4" />
              Confirm &amp; Save
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        variant="primary"
        title={`Save Sale Memo #${nextMemoId}?`}
        description={`This will record ${rows.length} service row(s) dated ${saleDate}, collecting ${formatTaka(
          totals.paid
        )}${totals.due.gt(0) ? ` and creating ${formatTaka(totals.due)} in customer dues` : ""}.`}
        confirmLabel="Confirm & Save Memo"
        pending={isPending}
        onConfirm={handleConfirmSave}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
