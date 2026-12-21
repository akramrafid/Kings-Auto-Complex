import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { useToast } from "@/components/ui/toast";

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

const NO_ANSWER =
  "No answer from the app, so this may not be saved. Nothing on this page was lost. In a new tab, check that Kings Auto opens and you're signed in, then try again.";

/**
 * Runs one save at a time. `action` returns the page to open next, or nothing to stay here. Leaving
 * keeps the lock, so a late second click can't save twice. If the app can't be reached, the page and
 * everything typed stay as they were (an uncaught error would replace them with the error screen).
 * State set before the first `await` shows when the save ends, whether or not it worked: close dialogs there.
 */
export function useSave(): [boolean, (action: () => Promise<string | void>) => void] {
  const router = useRouter();
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const busy = useRef(false);

  const save = (action: () => Promise<string | void>) => {
    if (busy.current) return;
    busy.current = true;
    startTransition(async () => {
      try {
        const next = await action();
        if (next) return router.push(next);
      } catch (err) {
        console.error(err);
        toast(NO_ANSWER, "error");
      }
      busy.current = false;
    });
  };
  return [isPending, save];
}
