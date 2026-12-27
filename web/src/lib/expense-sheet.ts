export const EXPENSE_SHEET_STORAGE_KEY = "kac_expense_sheet_draft_v1";

export interface PersistedExpenseRow {
  uid: number;
  key: string;
  rev: number | null;
  costId: number | null;
  costName: string;
  costAmount: string;
}

export interface PersistedExpenseDraft {
  version: 1;
  costDate: string;
  rows: PersistedExpenseRow[];
}

export function readExpenseSheetDraft(): PersistedExpenseDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(EXPENSE_SHEET_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedExpenseDraft;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.rows)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeExpenseSheetDraft(draft: PersistedExpenseDraft): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(EXPENSE_SHEET_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

export function clearExpenseSheetDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(EXPENSE_SHEET_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function pruneDeletedExpenseFromSheet(deletedCostId: number): void {
  if (typeof window === "undefined" || !Number.isInteger(deletedCostId) || deletedCostId <= 0) {
    return;
  }
  const draft = readExpenseSheetDraft();
  if (!draft) return;
  const remaining = draft.rows.filter((r) => r.costId !== deletedCostId);
  if (remaining.length === draft.rows.length) return;
  if (remaining.length === 0) {
    clearExpenseSheetDraft();
    return;
  }
  writeExpenseSheetDraft({ ...draft, rows: remaining });
}
