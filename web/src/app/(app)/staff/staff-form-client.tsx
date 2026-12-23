"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Save } from "@/components/ui/icons";
import { DatePickerField } from "@/components/ui/calendar-range-select";
import { createStaffAction, updateStaffAction } from "@/app/actions/catalog";
import { useToast } from "@/components/ui/toast";
import { useSave } from "@/lib/form-guards";

export function StaffFormClient({
  mode,
  staffId,
  initial,
}: {
  mode: "create" | "edit";
  staffId?: number;
  initial?: {
    joinDate: string;
    staffName: string;
    fatherName: string;
    nid: string;
    address: string;
    mobile: string;
    monthlySalary: string;
    dutyDays: number;
  };
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [joinDate, setJoinDate] = useState(initial?.joinDate ?? "");
  const [staffName, setStaffName] = useState(initial?.staffName ?? "");
  const [fatherName, setFatherName] = useState(initial?.fatherName ?? "");
  const [nid, setNid] = useState(initial?.nid ?? "");
  const [monthlySalary, setMonthlySalary] = useState(initial?.monthlySalary ?? "");
  const [dutyDays, setDutyDays] = useState(String(initial?.dutyDays ?? 30));
  const [mobile, setMobile] = useState(initial?.mobile ?? "");
  const [address, setAddress] = useState(initial?.address ?? "");
  const [isPending, save] = useSave();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    save(async () => {
      const payload = {
        joinDate,
        staffName,
        fatherName,
        nid,
        monthlySalary: Number(monthlySalary),
        dutyDays: Number(dutyDays) || 30,
        mobile,
        address,
      };
      const res =
        mode === "edit" && staffId
          ? await updateStaffAction(staffId, payload)
          : await createStaffAction(payload);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(
        mode === "edit" ? `Updated staff "${staffName}".` : `Added staff "${staffName}".`,
        "success"
      );
      return "/staff";
    });
  };

  return (
    <form onSubmit={handleSubmit} className="kac-sheet p-6 max-w-2xl space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="st-name" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
            Staff Name *
          </label>
          <input
            id="st-name"
            type="text"
            required
            value={staffName}
            onChange={(e) => setStaffName(e.target.value)}
            className="kac-input"
          />
        </div>
        <div>
          <label htmlFor="st-join" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
            Join Date
          </label>
          <DatePickerField
            id="st-join"
            value={joinDate}
            onChange={setJoinDate}
            clearable
          />
        </div>
        <div>
          <label htmlFor="st-father" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
            Father&apos;s Name
          </label>
          <input
            id="st-father"
            type="text"
            value={fatherName}
            onChange={(e) => setFatherName(e.target.value)}
            className="kac-input"
          />
        </div>
        <div>
          <label htmlFor="st-nid" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
            National ID (NID)
          </label>
          <input
            id="st-nid"
            type="text"
            value={nid}
            onChange={(e) => setNid(e.target.value)}
            className="kac-input font-mono"
          />
        </div>
        <div>
          <label htmlFor="st-salary" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
            Monthly Salary (৳) *
          </label>
          <input
            id="st-salary"
            type="number"
            min="0"
            step="0.01"
            required
            value={monthlySalary}
            onChange={(e) => setMonthlySalary(e.target.value)}
            className="kac-input num"
          />
        </div>
        <div>
          <label htmlFor="st-duty" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
            Duty Days (Default 30)
          </label>
          <input
            id="st-duty"
            type="number"
            min={1}
            max={31}
            value={dutyDays}
            onChange={(e) => setDutyDays(e.target.value)}
            className="kac-input num"
          />
        </div>
        <div>
          <label htmlFor="st-mobile" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
            Mobile Number
          </label>
          <input
            id="st-mobile"
            type="text"
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            className="kac-input font-mono"
          />
        </div>
        <div>
          <label htmlFor="st-addr" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--fg-secondary)" }}>
            Address *
          </label>
          <input
            id="st-addr"
            type="text"
            required
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="kac-input"
          />
        </div>
      </div>

      <div className="flex items-center gap-2 pt-2">
        <button type="submit" disabled={isPending} className="kac-btn kac-btn-primary">
          <Save className="h-4 w-4" />
          {isPending ? "Saving..." : mode === "edit" ? "Save Changes" : "Add Staff Member"}
        </button>
        <button type="button" onClick={() => router.back()} className="kac-btn kac-btn-secondary">
          Cancel
        </button>
      </div>
    </form>
  );
}
