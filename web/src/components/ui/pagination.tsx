"use client";

import React, { useState } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "@/components/ui/icons";

interface PaginationProps {
  page: number;
  totalPages: number;
  totalCount: number;
}

export function Pagination({ page, totalPages, totalCount }: PaginationProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [syncedPage, setSyncedPage] = useState(page);
  const [jumpValue, setJumpValue] = useState(String(page));

  if (syncedPage !== page) {
    setSyncedPage(page);
    setJumpValue(String(page));
  }

  const goTo = (target: number) => {
    const clamped = Math.min(Math.max(1, target), totalPages);
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", String(clamped));
    setJumpValue(String(clamped));
    router.push(`${pathname}?${params.toString()}`);
  };

  if (totalCount === 0) return null;

  return (
    <div
      className="no-print flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t text-sm"
      style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
    >
      <span className="num text-xs font-medium" style={{ color: "var(--fg-secondary)" }}>
        {totalCount.toLocaleString("en-IN")} record{totalCount === 1 ? "" : "s"} · Page {page} of{" "}
        {totalPages}
      </span>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => goTo(page - 1)}
          disabled={page <= 1}
          className="kac-btn kac-btn-secondary kac-btn-sm"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Previous
        </button>

        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = Number(jumpValue);
            if (Number.isFinite(parsed)) goTo(Math.floor(parsed));
          }}
        >
          <label htmlFor="kac-page-jump" className="sr-only">
            Jump to page
          </label>
          <input
            id="kac-page-jump"
            type="number"
            min={1}
            max={totalPages}
            value={jumpValue}
            onChange={(e) => setJumpValue(e.target.value)}
            className="kac-input kac-input-compact num text-center"
            style={{ width: "4.25rem" }}
          />
          <button type="submit" className="kac-btn kac-btn-secondary kac-btn-sm">
            Go
          </button>
        </form>

        <button
          type="button"
          onClick={() => goTo(page + 1)}
          disabled={page >= totalPages}
          className="kac-btn kac-btn-secondary kac-btn-sm"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
