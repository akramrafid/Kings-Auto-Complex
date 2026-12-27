"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Banknote,
  Check,
  ChevronDown,
  CreditCard,
  HandCoins,
} from "@/components/ui/icons";
import { PAYMENT_STATUSES, type PaymentStatus } from "@/lib/constants";

interface StatusVisual {
  jewelBg: string;
  jewelBorder?: string;
  icon: React.ReactNode;
}

const STATUS_VISUALS: Record<PaymentStatus, StatusVisual> = {
  unpaid: {
    jewelBg: "linear-gradient(180deg, #dc2626 0%, #b41818 100%)",
    icon: <AlertCircle className="h-3 w-3" />,
  },
  due: {
    jewelBg: "linear-gradient(180deg, #d97706 0%, #b45309 100%)",
    icon: <HandCoins className="h-3 w-3" />,
  },
  cash: {
    jewelBg: "linear-gradient(180deg, #169458 0%, #0d6e40 100%)",
    icon: <Banknote className="h-3 w-3" />,
  },
  bkash: {
    jewelBg: "#ffffff",
    jewelBorder: "rgba(226, 19, 110, 0.28)",
    icon: (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src="/images/bkash-logo.png"
        alt=""
        width={14}
        height={14}
        className="h-3.5 w-3.5 object-contain"
      />
    ),
  },
  nagad: {
    jewelBg: "#ffffff",
    jewelBorder: "rgba(242, 101, 34, 0.34)",
    icon: (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src="/images/nagad-logo.png"
        alt=""
        width={14}
        height={14}
        className="h-3.5 w-3.5 object-contain"
      />
    ),
  },
  card: {
    jewelBg: "linear-gradient(180deg, #2563eb 0%, #1d4ed8 100%)",
    icon: <CreditCard className="h-3 w-3" />,
  },
  account: {
    jewelBg: "#ffffff",
    jewelBorder: "rgba(33, 133, 213, 0.34)",
    icon: (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src="/images/account-pay-icon.png"
        alt=""
        width={15}
        height={15}
        className="h-3.5 w-3.5 object-contain rounded-full"
      />
    ),
  },
};

function PaymentJewel({ status }: { status: PaymentStatus }) {
  const vis = STATUS_VISUALS[status];
  return (
    <span
      className="kac-badge-jewel"
      style={{
        background: vis.jewelBg,
        border: vis.jewelBorder ? `1px solid ${vis.jewelBorder}` : undefined,
      }}
      aria-hidden="true"
    >
      {vis.icon}
    </span>
  );
}

export function PaymentStatusSelect({
  id,
  value,
  exclude,
  onChange,
}: {
  id: string;
  value: PaymentStatus;
  /** A status that can't be chosen here. */
  exclude?: PaymentStatus;
  onChange: (next: PaymentStatus) => void;
}) {
  const statuses = useMemo(() => PAYMENT_STATUSES.filter((s) => s.value !== exclude), [exclude]);
  const listboxId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const typeaheadRef = useRef<{ buffer: string; timer: number | null }>({
    buffer: "",
    timer: null,
  });

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(
      0,
      statuses.findIndex((s) => s.value === value)
    )
  );
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    openAbove: boolean;
  } | null>(null);

  const selected =
    statuses.find((s) => s.value === value) ?? PAYMENT_STATUSES[0];

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const menuHeight = statuses.length * 38 + 12;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openAbove = spaceBelow < menuHeight && rect.top > menuHeight;
    const width = Math.max(rect.width, 168);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const left = Math.min(Math.max(8, rect.left), maxLeft);
    setCoords({
      top: openAbove ? rect.top - 4 : rect.bottom + 4,
      left,
      width,
      openAbove,
    });
  }, [statuses]);

  const openMenu = useCallback(() => {
    const idx = statuses.findIndex((s) => s.value === value);
    setActiveIndex(idx >= 0 ? idx : 0);
    updatePosition();
    setOpen(true);
  }, [statuses, updatePosition, value]);

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const selectValue = useCallback(
    (next: PaymentStatus) => {
      onChange(next);
      closeMenu(true);
    },
    [closeMenu, onChange]
  );

  // Close on outside click, scroll, or resize while open
  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        (triggerRef.current && triggerRef.current.contains(target)) ||
        (menuRef.current && menuRef.current.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };

    const onScrollOrResize = () => updatePosition();

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    const ta = typeaheadRef.current;
    return () => {
      if (ta.timer !== null) window.clearTimeout(ta.timer);
    };
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Tab") {
      if (open) setOpen(false);
      return;
    }

    if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        closeMenu(true);
      }
      return;
    }

    if (e.key === "Enter" || e.key === " ") {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      if (!open) {
        openMenu();
      } else {
        const chosen = statuses[activeIndex];
        if (chosen) selectValue(chosen.value);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else {
        setActiveIndex((prev) => (prev + 1) % statuses.length);
      }
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else {
        setActiveIndex((prev) =>
          prev <= 0 ? statuses.length - 1 : prev - 1
        );
      }
      return;
    }

    if (e.key === "Home" && open) {
      e.preventDefault();
      setActiveIndex(0);
      return;
    }

    if (e.key === "End" && open) {
      e.preventDefault();
      setActiveIndex(statuses.length - 1);
      return;
    }

    // Fast typeahead (e.g. typing "Cash", "bKash", "Nagad", "Card", "Unpaid")
    if (
      e.key.length === 1 &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      /[a-z0-9]/i.test(e.key)
    ) {
      e.preventDefault();
      const ta = typeaheadRef.current;
      if (ta.timer !== null) window.clearTimeout(ta.timer);
      const nextBuffer = (ta.buffer + e.key).toLowerCase();
      ta.buffer = nextBuffer;
      ta.timer = window.setTimeout(() => {
        ta.buffer = "";
        ta.timer = null;
      }, 600);

      const matchIdx = statuses.findIndex(
        (st) =>
          st.label.toLowerCase().startsWith(nextBuffer) ||
          st.value.toLowerCase().startsWith(nextBuffer)
      );
      if (matchIdx >= 0) {
        const match = statuses[matchIdx]!;
        setActiveIndex(matchIdx);
        if (match.value !== value) {
          onChange(match.value);
        }
      }
    }
  };

  const activeOptionId = open
    ? `${listboxId}-opt-${statuses[activeIndex]?.value ?? value}`
    : undefined;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={activeOptionId}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleKeyDown}
        className="kac-select kac-select-compact flex items-center justify-between gap-1.5 text-left font-semibold cursor-pointer"
      >
        <span className="flex items-center gap-2 min-w-0">
          <PaymentJewel status={selected.value} />
          <span className="truncate">{selected.label}</span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
          style={{ color: "var(--fg-muted)" }}
        />
      </button>

      {open && coords && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              id={listboxId}
              role="listbox"
              aria-labelledby={id}
              style={{
                position: "fixed",
                top: coords.top,
                left: coords.left,
                width: coords.width,
                transform: coords.openAbove ? "translateY(-100%)" : undefined,
                zIndex: 95,
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-strong)",
                boxShadow: "0 12px 28px -8px rgba(0, 0, 0, 0.22)",
              }}
              className="rounded-lg border p-1"
            >
              {statuses.map((st, idx) => {
                const isSelected = st.value === value;
                const isActive = idx === activeIndex;
                return (
                  <div
                    key={st.value}
                    id={`${listboxId}-opt-${st.value}`}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => selectValue(st.value)}
                    className="flex items-center justify-between gap-2 rounded-md px-2.5 py-2 text-[13px] font-semibold cursor-pointer select-none"
                    style={{
                      backgroundColor: isSelected
                        ? "var(--gold-soft)"
                        : isActive
                          ? "var(--bg-subtle)"
                          : "transparent",
                      color:
                        st.value === "unpaid" && isSelected
                          ? "var(--status-unpaid-fg)"
                          : "var(--fg-primary)",
                    }}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <PaymentJewel status={st.value} />
                      <span className="truncate">{st.label}</span>
                    </span>
                    {isSelected ? (
                      <Check
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: "var(--gold-text)" }}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>,
            document.body
          )
        : null}
    </>
  );
}
