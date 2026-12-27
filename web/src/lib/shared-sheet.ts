/** Keeps an open counter sheet the same on every signed-in device. The server side is `server/sheets.ts`. */

export type SheetName = "sales" | "expenses";

export interface SheetRow {
  key: string;
  rev: number;
  /** The sale or expense this row is already counted as. */
  liveId: number | null;
  memoId: number | null;
  data: Record<string, unknown>;
}

export interface TodayFigures {
  nextMemoId: number;
  otherSales: string;
  duesReceived: string;
  expenses: string;
  salaries: string;
}

export interface SheetSnapshot {
  date: string | null;
  keys: string[];
  rows: SheetRow[];
  today?: TodayFigures;
  /** The date in Bangladesh now, by the server's clock. */
  todayDate?: string;
}

export interface SheetSaveResult {
  revs: Record<string, number>;
  /** Rows another device changed or removed first, so this device's edit was not kept. */
  lost: string[];
  date: string | null;
}

export interface LocalSheetRow {
  key: string;
  liveId: number | null;
  /** Blank rows stay on this device until something is typed in them. */
  hasContent: boolean;
  data: Record<string, unknown>;
}

export interface SheetChange {
  rows: SheetRow[];
  gone: string[];
  date: string | null;
  /** This device's own last edit to one of these rows was dropped. */
  lostEdits: boolean;
}

export interface SheetHandlers {
  /** Another device changed the sheet. */
  onRemote(change: SheetChange): void;
  onToday?(today: TodayFigures): void;
  onTodayDate?(date: string): void;
  /** Revs changed: update the copy kept in this browser. */
  onSaved(): void;
}

const SAVE_DELAY_MS = 400;
const POLL_MS = 10_000;
const MAX_REQUEST_LENGTH = 2_000_000; // Vercel refuses bodies over 4.5 MB, and bill photos are large

let lastKeyTime = 0;

/** Time first, and never the same time twice, so rows sort in the order they were added. */
export function newRowKey(): string {
  lastKeyTime = Math.max(lastKeyTime + 1, Date.now());
  return `${lastKeyTime}-${Math.random().toString(36).slice(2, 12).padEnd(10, "0")}`;
}

export class SharedSheet {
  /** What the server holds. `json` is null until the screen has shown a row just received. */
  private readonly saved = new Map<string, { rev: number; json: string | null }>();
  private local = new Map<string, LocalSheetRow & { json: string }>();
  private readonly removed = new Set<string>();
  private since = 0;
  private date = "";
  private savedDate: string | null;
  private queue: Promise<unknown> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closed = false;
  private handlers: SheetHandlers | null = null;

  constructor(
    private readonly name: SheetName,
    snapshot: SheetSnapshot
  ) {
    this.savedDate = snapshot.date;
    this.remember(snapshot.rows);
  }

  rev(key: string): number | null {
    return this.saved.get(key)?.rev ?? null;
  }

  setRev(key: string, rev: number): void {
    const row = this.saved.get(key);
    if (!row) return;
    this.saved.set(key, { ...row, rev });
    this.handlers?.onSaved();
  }

  /**
   * Of the rows this browser kept, returns those to show as they are here. An edit that was never
   * sent survives, unless the row has since changed or gone on another device.
   */
  adopt<T extends { key: string; rev: number | null; json: string }>(kept: T[], snapshot: SheetSnapshot): T[] {
    const theirs = new Map(snapshot.rows.map((row) => [row.key, row]));
    return kept.filter((row) => {
      const stored = theirs.get(row.key);
      if (!stored) return row.rev === null;
      if (row.rev !== null && row.rev < stored.rev) return false;
      const rev = Math.max(stored.rev, row.rev ?? 0);
      if (rev > stored.rev || JSON.stringify(stored.data) !== row.json) {
        this.saved.set(row.key, { rev, json: "" }); // differs from what is stored, so it gets sent
      }
      return true;
    });
  }

  /** Tells the sheet what is on this screen; changed rows are saved shortly after. */
  update(rows: LocalSheetRow[], date: string): void {
    this.local = new Map(rows.map((row) => [row.key, { ...row, json: JSON.stringify(row.data) }]));
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date))) this.date = date;
    for (const [key, row] of this.local) {
      const saved = this.saved.get(key);
      if (saved && saved.json === null) this.saved.set(key, { ...saved, json: row.json });
    }
    clearTimeout(this.timer);
    if (this.isDirty()) this.timer = setTimeout(() => void this.save(), SAVE_DELAY_MS);
  }

  /** Even for a row not saved yet: the request that saves it may already be on its way. */
  remove(key: string): void {
    this.local.delete(key);
    this.removed.add(key);
    void this.save();
  }

  /** The row was taken off the sheet by another request. */
  forget(key: string): void {
    this.local.delete(key);
    this.saved.delete(key);
  }

  /** False if the rows could not be saved; they stay on this device and are tried again with the next poll. */
  save(): Promise<boolean> {
    clearTimeout(this.timer);
    return this.run(() => this.push());
  }

  /** Saves the rows, then runs a request that depends on them before anything else is sent. Null: not saved. */
  act<T>(task: () => Promise<T>): Promise<T | null> {
    clearTimeout(this.timer);
    return this.run(async () => ((await this.push()) ? task() : null));
  }

  poll(): Promise<void> {
    return this.run(async () => {
      if (this.closed || !(await this.push())) return;
      const res = await this.request<SheetSnapshot>(`?since=${this.since}`);
      if (res) this.receive(res);
    });
  }

  /** The sheet was saved as memos: this screen is done with it. */
  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
  }

  start(handlers: SheetHandlers): () => void {
    this.handlers = handlers;
    const onVisible = () => void (document.visibilityState === "visible" ? this.poll() : this.save());
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void this.poll();
    }, POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    void this.poll(); // Back can show a page rendered a while ago
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      void this.save();
    };
  }

  /** One request at a time, so an answer can't arrive describing an older sheet than the one before it. */
  private run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private changedRows() {
    return [...this.local.values()].filter((row) => {
      const saved = this.saved.get(row.key);
      return saved ? saved.json !== null && saved.json !== row.json : row.hasContent;
    });
  }

  private dateChanged(): boolean {
    return this.savedDate !== null && this.date !== "" && this.date !== this.savedDate;
  }

  private isDirty(): boolean {
    return !this.closed && (this.removed.size > 0 || this.dateChanged() || this.changedRows().length > 0);
  }

  private remember(rows: SheetRow[]): void {
    for (const row of rows) {
      this.saved.set(row.key, { rev: row.rev, json: null });
      this.since = Math.max(this.since, row.rev);
    }
  }

  private async push(): Promise<boolean> {
    while (this.isDirty()) {
      const batch: ReturnType<SharedSheet["changedRows"]> = [];
      let length = 0;
      for (const row of this.changedRows()) {
        if (batch.length > 0 && length + row.json.length > MAX_REQUEST_LENGTH) break;
        batch.push(row);
        length += row.json.length;
      }
      const removed = [...this.removed];
      const date = this.date;
      const res = await this.request<SheetSaveResult>("", {
        date,
        setDate: this.dateChanged(),
        rows: batch.map((row) => ({ key: row.key, rev: this.rev(row.key), liveId: row.liveId, data: row.data })),
        removed,
      });
      if (!res) return false;

      for (const key of removed) {
        this.removed.delete(key);
        this.saved.delete(key);
      }
      for (const row of batch) {
        const rev = res.revs[row.key];
        if (rev !== undefined) this.saved.set(row.key, { rev, json: row.json });
      }
      this.savedDate = res.date;
      if (res.date !== null && res.date !== date && this.date === date) {
        this.date = res.date;
        this.handlers?.onRemote({ rows: [], gone: [], date: res.date, lostEdits: false });
      }
      if (res.lost.length > 0 && !(await this.takeTheirs(res.lost))) return false;
      this.handlers?.onSaved();
    }
    return true;
  }

  private async takeTheirs(lost: string[]): Promise<boolean> {
    const res = await this.request<SheetSnapshot>("?since=0");
    if (!res) return false;
    for (const key of lost) this.forget(key);
    this.receive(res, lost);
    return true;
  }

  private receive(snapshot: SheetSnapshot, lost: string[] = []): void {
    const there = new Set(snapshot.keys);
    const gone = [...this.saved.keys(), ...lost].filter((key) => !there.has(key));
    for (const key of gone) this.forget(key);
    // A row also being edited here is left alone: saving it settles whose version stands
    const edited = new Set(this.changedRows().map((row) => row.key));
    const rows = snapshot.rows.filter(
      (row) => row.rev !== this.rev(row.key) && !this.removed.has(row.key) && !edited.has(row.key)
    );
    for (const row of snapshot.rows) {
      if (!edited.has(row.key)) this.since = Math.max(this.since, row.rev); // an edited row is asked for again
    }
    this.remember(rows);

    const date = snapshot.date !== null && snapshot.date !== this.date && !this.dateChanged() ? snapshot.date : null;
    if (date !== null) this.date = date;
    if (date !== null || snapshot.date === null || this.savedDate === null) this.savedDate = snapshot.date;
    if (rows.length > 0 || gone.length > 0 || date !== null) {
      this.handlers?.onRemote({ rows, gone, date, lostEdits: lost.length > 0 });
    }
    if (snapshot.today) this.handlers?.onToday?.(snapshot.today);
    if (snapshot.todayDate) this.handlers?.onTodayDate?.(snapshot.todayDate);
  }

  private async request<T>(query: string, body?: unknown): Promise<T | null> {
    try {
      const resp = await fetch(`/api/sheets/${this.name}${query}`, {
        cache: "no-store",
        ...(body === undefined
          ? {}
          : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
      return resp.ok ? ((await resp.json()) as T) : null;
    } catch {
      return null; // offline: tried again with the next poll
    }
  }
}
