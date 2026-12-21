import { useEffect, useRef } from "react";

/**
 * Warns before leaving a page with unsaved entries. `beforeunload` alone misses links inside the
 * app, which change page without a reload, so clicks on them ask too.
 */
export function useUnsavedWarning(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    const onClick = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!link || link.getAttribute("target") === "_blank" || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (!window.confirm("Leave this page? Entries that aren't saved will be lost.")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);
}

/** Runs one save at a time, so a fast double-click can't save twice before the button disables. */
export function useSubmitOnce(): (save: () => Promise<void>) => Promise<void> {
  const busy = useRef(false);
  return async (save) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await save();
    } finally {
      busy.current = false;
    }
  };
}
