"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "@/components/ui/icons";

export interface PremiumSelectOption {
  value: string;
  label: string;
  /** Optional right-aligned secondary metadata (e.g. formatted service price). */
  meta?: string;
  /** Optional custom leading visual (e.g. paint swatch, avatar monogram, or logo). */
  leading?: React.ReactNode;
  /** Optional keywords for search & typeahead matching. */
  keywords?: string;
}

export function PremiumSelect({
  id,
  value,
  options,
  placeholder = "Select...",
  leadingPlaceholder,
  onChange,
  invalid,
  searchable = false,
  searchPlaceholder = "Search...",
  compact = false,
  triggerClassName = "",
  minMenuWidth = 220,
}: {
  id: string;
  value: string;
  options: PremiumSelectOption[];
  placeholder?: string;
  leadingPlaceholder?: React.ReactNode;
  onChange: (nextValue: string) => void;
  invalid?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  compact?: boolean;
  triggerClassName?: string;
  minMenuWidth?: number;
}) {
  const listboxId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
  const typeaheadRef = useRef<{ buffer: string; timer: number | null }>({
    buffer: "",
    timer: null,
  });

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    openAbove: boolean;
  } | null>(null);

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value]
  );

  const showSearch = searchable && options.length > 7;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.meta && o.meta.toLowerCase().includes(q)) ||
        (o.keywords && o.keywords.toLowerCase().includes(q))
    );
  }, [options, query]);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedHeight = Math.min(options.length * 36 + (showSearch ? 52 : 12), 310);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openAbove = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    const width = Math.min(Math.max(rect.width, minMenuWidth), window.innerWidth - 16);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const left = Math.min(Math.max(8, rect.left), maxLeft);
    setCoords({
      top: openAbove ? rect.top - 4 : rect.bottom + 4,
      left,
      width,
      openAbove,
    });
  }, [minMenuWidth, options.length, showSearch]);

  const openMenu = useCallback(() => {
    setQuery("");
    const idx = options.findIndex((o) => o.value === value);
    setActiveIndex(idx >= 0 ? idx : 0);
    updatePosition();
    setOpen(true);
    if (showSearch) {
      window.setTimeout(() => searchInputRef.current?.focus(), 0);
    }
  }, [options, showSearch, updatePosition, value]);

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false);
    setQuery("");
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const selectOption = useCallback(
    (opt: PremiumSelectOption) => {
      onChange(opt.value);
      closeMenu(true);
    },
    [closeMenu, onChange]
  );

  // Close on outside click or resize; keep position aligned on scroll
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
      setQuery("");
    };

    const onScrollOrResize = (e: Event) => {
      // Do not reposition or close when scrolling inside the dropdown list itself
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [open, updatePosition]);

  // Keep keyboard-highlighted option scrolled into view
  useEffect(() => {
    if (!open) return;
    const node = optionRefs.current[activeIndex];
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, open]);

  useEffect(() => {
    const ta = typeaheadRef.current;
    return () => {
      if (ta.timer !== null) window.clearTimeout(ta.timer);
    };
  }, []);

  const handleNavigationKeys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        closeMenu(true);
      }
      return true;
    }

    if (e.key === "Tab") {
      if (open) {
        setOpen(false);
        setQuery("");
      }
      return true;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else if (filteredOptions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % filteredOptions.length);
      }
      return true;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else if (filteredOptions.length > 0) {
        setActiveIndex((prev) =>
          prev <= 0 ? filteredOptions.length - 1 : prev - 1
        );
      }
      return true;
    }

    if (e.key === "Home" && open && filteredOptions.length > 0) {
      e.preventDefault();
      setActiveIndex(0);
      return true;
    }

    if (e.key === "End" && open && filteredOptions.length > 0) {
      e.preventDefault();
      setActiveIndex(filteredOptions.length - 1);
      return true;
    }

    if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else {
        const chosen = filteredOptions[activeIndex];
        if (chosen) selectOption(chosen);
      }
      return true;
    }

    return false;
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (handleNavigationKeys(e)) return;

    const ta = typeaheadRef.current;

    // Space opens the dropdown when not mid-typeahead
    if (e.key === " " && !ta.buffer) {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else {
        const chosen = filteredOptions[activeIndex];
        if (chosen) selectOption(chosen);
      }
      return;
    }

    // Native-grade typeahead supporting spaces & punctuation (e.g. "Full Wash (Sedan)", "white")
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (ta.timer !== null) window.clearTimeout(ta.timer);
      const nextBuffer = (ta.buffer + e.key).toLowerCase();
      ta.buffer = nextBuffer;
      ta.timer = window.setTimeout(() => {
        ta.buffer = "";
        ta.timer = null;
      }, 750);

      const matchIdx = options.findIndex(
        (opt) =>
          opt.label.toLowerCase().startsWith(nextBuffer) ||
          opt.value.toLowerCase().startsWith(nextBuffer) ||
          (opt.keywords && opt.keywords.toLowerCase().startsWith(nextBuffer))
      );
      if (matchIdx >= 0) {
        const match = options[matchIdx]!;
        setActiveIndex(matchIdx);
        if (match.value !== value) {
          onChange(match.value);
        }
      }
    }
  };

  const safeActiveIndex =
    filteredOptions.length > 0
      ? Math.min(activeIndex, filteredOptions.length - 1)
      : 0;
  const activeOptionId =
    open && filteredOptions[safeActiveIndex]
      ? `${listboxId}-opt-${safeActiveIndex}`
      : undefined;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        data-value={value}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={activeOptionId}
        aria-invalid={invalid || undefined}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        className={`kac-select kac-select-compact flex items-center justify-between gap-1.5 text-left cursor-pointer ${
          compact ? "!h-7 !py-0 !px-2.5 text-xs rounded-[7px]" : ""
        } ${triggerClassName}`}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {selected?.leading ? (
            <span className="shrink-0 flex items-center">{selected.leading}</span>
          ) : !selected && leadingPlaceholder ? (
            <span className="shrink-0 flex items-center">{leadingPlaceholder}</span>
          ) : null}
          <span
            className={`truncate ${selected ? "font-medium" : ""}`}
            style={{ color: selected ? "var(--fg-primary)" : "var(--fg-muted)" }}
          >
            {selected ? selected.label : placeholder}
          </span>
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
              style={{
                position: "fixed",
                top: coords.top,
                left: coords.left,
                width: coords.width,
                transform: coords.openAbove ? "translateY(-100%)" : undefined,
                zIndex: 65,
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-strong)",
                boxShadow:
                  "0 14px 32px -8px rgba(0, 0, 0, 0.24), 0 4px 12px -4px rgba(0, 0, 0, 0.08)",
              }}
              className="rounded-xl border overflow-hidden"
            >
              {showSearch ? (
                <div
                  className="flex items-center gap-2 px-2.5 py-2 border-b"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--bg-subtle)",
                  }}
                >
                  <Search
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: "var(--fg-muted)" }}
                  />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setActiveIndex(0);
                    }}
                    onKeyDown={(e) => {
                      if (handleNavigationKeys(e)) return;
                    }}
                    placeholder={searchPlaceholder}
                    aria-label={searchPlaceholder}
                    className="w-full bg-transparent text-xs outline-none placeholder:text-[var(--fg-muted)]"
                    style={{ color: "var(--fg-primary)" }}
                  />
                </div>
              ) : null}

              <div
                id={listboxId}
                role="listbox"
                aria-labelledby={id}
                className="max-h-60 overflow-y-auto p-1"
              >
                {filteredOptions.length === 0 ? (
                  <div
                    className="px-3 py-4 text-center text-xs"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    No matching options
                  </div>
                ) : (
                  filteredOptions.map((opt, idx) => {
                    const isSelected = opt.value === value && value !== "";
                    const isActive = idx === safeActiveIndex;
                    return (
                      <div
                        key={opt.value}
                        ref={(node) => {
                          optionRefs.current[idx] = node;
                        }}
                        id={`${listboxId}-opt-${idx}`}
                        role="option"
                        aria-selected={isSelected}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => selectOption(opt)}
                        className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[13px] cursor-pointer select-none"
                        style={{
                          backgroundColor: isSelected
                            ? "var(--gold-soft)"
                            : isActive
                              ? "var(--bg-subtle)"
                              : "transparent",
                          color: "var(--fg-primary)",
                        }}
                      >
                        <span className="flex items-center gap-2 min-w-0 flex-1">
                          {opt.leading ? (
                            <span className="shrink-0 flex items-center">{opt.leading}</span>
                          ) : null}
                          <span className={`truncate ${isSelected ? "font-semibold" : "font-medium"}`}>
                            {opt.label}
                          </span>
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          {opt.meta ? (
                            <span
                              className="num text-[11px] font-semibold px-1.5 py-0.5 rounded"
                              style={{
                                backgroundColor: isSelected
                                  ? "rgba(240, 190, 40, 0.18)"
                                  : "var(--bg-subtle)",
                                color: isSelected ? "var(--gold-text)" : "var(--fg-secondary)",
                              }}
                            >
                              {opt.meta}
                            </span>
                          ) : null}
                          {isSelected ? (
                            <Check
                              className="h-3.5 w-3.5 shrink-0"
                              style={{ color: "var(--gold-text)" }}
                            />
                          ) : null}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
