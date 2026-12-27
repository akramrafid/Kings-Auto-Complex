"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Pencil, Plus, Search } from "@/components/ui/icons";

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
  name,
  value,
  defaultValue = "",
  options,
  placeholder = "Select...",
  leadingPlaceholder,
  onChange,
  invalid,
  disabled = false,
  searchable = false,
  searchPlaceholder = "Search...",
  compact = false,
  triggerClassName = "",
  minMenuWidth = 220,
  onEditOption,
  onAddOption,
  addLabel = "Add new",
}: {
  id: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  options: PremiumSelectOption[];
  placeholder?: string;
  leadingPlaceholder?: React.ReactNode;
  onChange?: (nextValue: string) => void;
  invalid?: boolean;
  disabled?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  compact?: boolean;
  triggerClassName?: string;
  minMenuWidth?: number;
  /** Shows a pencil on every option. */
  onEditOption?: (value: string) => void;
  /** Shows an add button under the list; gets what was typed in the search box. */
  onAddOption?: (query: string) => void;
  addLabel?: string;
}) {
  const listboxId = useId();
  const isControlled = value !== undefined;
  const [innerValue, setInnerValue] = useState(defaultValue);
  const currentValue = isControlled ? value : innerValue;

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
    () => options.find((o) => o.value === currentValue) ?? null,
    [options, currentValue]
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
    const estimatedHeight = Math.min(options.length * 36 + (showSearch ? 52 : 12), 310) + (onAddOption ? 44 : 0);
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
  }, [minMenuWidth, onAddOption, options.length, showSearch]);

  const openMenu = useCallback(() => {
    if (disabled) return;
    setQuery("");
    const idx = options.findIndex((o) => o.value === currentValue);
    setActiveIndex(idx >= 0 ? idx : 0);
    updatePosition();
    setOpen(true);
    if (showSearch) {
      window.setTimeout(() => searchInputRef.current?.focus(), 0);
    }
  }, [currentValue, disabled, options, showSearch, updatePosition]);

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false);
    setQuery("");
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const selectOption = useCallback(
    (opt: PremiumSelectOption) => {
      if (!isControlled) setInnerValue(opt.value);
      onChange?.(opt.value);
      closeMenu(true);
    },
    [closeMenu, isControlled, onChange]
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
        if (chosen) {
          selectOption(chosen);
        } else if (onAddOption && query.trim()) {
          const typed = query.trim();
          closeMenu();
          onAddOption(typed);
        }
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
        if (match.value !== currentValue) {
          if (!isControlled) setInnerValue(match.value);
          onChange?.(match.value);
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
      {name ? <input type="hidden" name={name} value={currentValue} /> : null}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        disabled={disabled}
        data-value={currentValue}
        data-open={open ? "true" : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={activeOptionId}
        aria-invalid={invalid || undefined}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        style={
          open
            ? {
                borderColor: "var(--gold-text)",
                boxShadow: "0 0 0 3px var(--gold-soft)",
              }
            : undefined
        }
        className={`kac-select ${
          compact
            ? "kac-select-compact !h-7 !py-0 !px-2.5 text-xs rounded-[7px]"
            : "kac-select-compact !h-[38px] !rounded-[9px] !px-3 shadow-[0_1px_2px_rgba(23,21,18,0.04)]"
        } flex items-center justify-between gap-2 text-left transition-[border-color,box-shadow,background-color] duration-150 ${
          disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
        } ${triggerClassName}`}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {selected?.leading ? (
            <span className="shrink-0 flex items-center">{selected.leading}</span>
          ) : !selected && leadingPlaceholder ? (
            <span className="shrink-0 flex items-center">{leadingPlaceholder}</span>
          ) : null}
          <span
            className={`truncate ${selected ? "font-semibold" : "font-medium"}`}
            style={{ color: selected ? "var(--fg-primary)" : "var(--fg-muted)" }}
          >
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <span
          className="inline-flex items-center justify-center h-5 w-5 rounded-md shrink-0 transition-colors"
          style={
            open
              ? { backgroundColor: "var(--gold-soft)", color: "var(--gold-text)" }
              : { color: "var(--fg-muted)" }
          }
          aria-hidden="true"
        >
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform duration-150 ${
              open ? "rotate-180" : ""
            }`}
          />
        </span>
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
                zIndex: 95,
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-strong)",
                boxShadow:
                  "0 18px 40px -10px rgba(23, 21, 18, 0.26), 0 6px 14px -6px rgba(23, 21, 18, 0.10), inset 0 1px 0 rgba(255, 255, 255, 0.35)",
                animation: "kac-cal-enter 130ms cubic-bezier(0.22, 1, 0.36, 1)",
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
                className="max-h-60 overflow-y-auto p-1.5 space-y-0.5"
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
                    const isSelected = opt.value === currentValue && currentValue !== "";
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
                        className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] cursor-pointer select-none transition-colors duration-100"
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
                          {onEditOption ? (
                            <button
                              type="button"
                              tabIndex={-1}
                              aria-label={`Edit ${opt.label}`}
                              title="Edit name and price"
                              onClick={(e) => {
                                e.stopPropagation();
                                closeMenu();
                                onEditOption(opt.value);
                              }}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md cursor-pointer hover:bg-[var(--gold-soft)]"
                              style={{ color: "var(--fg-secondary)" }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
              {onAddOption ? (
                <button
                  type="button"
                  onClick={() => {
                    const typed = query.trim();
                    closeMenu();
                    onAddOption(typed);
                  }}
                  className="flex w-full items-center gap-2 border-t px-4 py-2.5 text-left text-[13px] font-semibold cursor-pointer hover:bg-[var(--bg-subtle)]"
                  style={{ borderColor: "var(--border-subtle)", color: "var(--gold-text)" }}
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{query.trim() ? `${addLabel} "${query.trim()}"` : addLabel}</span>
                </button>
              ) : null}
            </div>,
            document.body
          )
        : null}
    </>
  );
}
