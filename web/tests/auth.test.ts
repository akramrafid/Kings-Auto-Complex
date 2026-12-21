import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import {
  authenticateCredentials,
  changeUserPassword,
  checkLoginRateLimit,
  clearLoginRateLimit,
  clearSessionCookie,
  createSessionRecord,
  getSession,
  hashPassword,
  recordFailedLogin,
  requireActionSession,
  requirePageSession,
  safeNextPath,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  UnauthorizedError,
  validateSessionToken,
} from "@/lib/auth";
import { getDb } from "@/lib/db";
import { userMessage } from "@/lib/errors";
import { copyOfAnonDb } from "./anon-db";

const jar = vi.hoisted(() => new Map<string, { value: string; options?: Record<string, unknown> }>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => jar.get(name),
    set: (name: string, value: string, options: Record<string, unknown>) => jar.set(name, { value, options }),
    delete: (name: string) => jar.delete(name),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirected to ${to}`);
  },
}));

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const PASSWORD = "right-password";

describe("owner sign-in", () => {
  let db: DatabaseSync;
  let close: () => void;
  let ownerId: number;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-21T04:00:00Z") });
    const copy = copyOfAnonDb();
    ({ db, close } = copy);
    vi.stubEnv("DATABASE_PATH", copy.file);
    ownerId = Number(
      db.prepare("INSERT INTO app_user (username, password_hash, display_name) VALUES ('owner', ?, 'Owner')").run(hashPassword(PASSWORD)).lastInsertRowid
    );
    jar.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    close();
  });

  it("accepts the right password only, and never stores it", () => {
    expect(authenticateCredentials(db, " Owner ", PASSWORD)).toMatchObject({ id: ownerId, username: "owner" });
    expect(authenticateCredentials(db, "owner", "wrong-password")).toBeNull();
    expect(authenticateCredentials(db, "nobody", PASSWORD)).toBeNull();
    const { password_hash } = db.prepare("SELECT password_hash FROM app_user").get() as { password_hash: string };
    expect(password_hash).not.toContain(PASSWORD);
    expect(hashPassword(PASSWORD)).not.toBe(password_hash); // salted
  });

  it("keeps a session for 30 days, storing only a hash of its token", () => {
    const { token } = createSessionRecord(db, ownerId);
    expect(validateSessionToken(db, token)?.username).toBe("owner");
    expect(validateSessionToken(db, "0".repeat(64))).toBeNull();
    expect(JSON.stringify(db.prepare("SELECT * FROM app_session").all())).not.toContain(token);
    vi.advanceTimersByTime(29 * DAY);
    expect(validateSessionToken(db, token)).not.toBeNull();
    vi.advanceTimersByTime(2 * DAY);
    expect(validateSessionToken(db, token)).toBeNull();
    expect(db.prepare("SELECT COUNT(*) AS c FROM app_session").get()).toEqual({ c: 0 });
  });

  it("changes the password only with the current one, and signs out every browser", () => {
    const { token } = createSessionRecord(db, ownerId);
    expect(changeUserPassword(db, ownerId, "wrong-password", "new-password")).toEqual({ ok: false, error: "Current password is incorrect." });
    expect(changeUserPassword(db, ownerId, PASSWORD, "short")).toMatchObject({ ok: false });
    expect(validateSessionToken(db, token)).not.toBeNull();
    expect(changeUserPassword(db, ownerId, PASSWORD, "new-password")).toEqual({ ok: true });
    expect(validateSessionToken(db, token)).toBeNull();
    expect(authenticateCredentials(db, "owner", PASSWORD)).toBeNull();
    expect(authenticateCredentials(db, "owner", "new-password")).not.toBeNull();
  });

  it("locks a username for 15 minutes after 8 wrong passwords, and everyone after 40", () => {
    for (let i = 0; i < 8; i++) recordFailedLogin("guessed");
    expect(checkLoginRateLimit("guessed")).toEqual({ allowed: false, retryAfterSeconds: 15 * 60 });
    expect(checkLoginRateLimit("owner").allowed).toBe(true);
    clearLoginRateLimit("guessed");
    expect(checkLoginRateLimit("guessed").allowed).toBe(true);
    for (let i = 0; i < 32; i++) recordFailedLogin(`name-${i}`);
    expect(checkLoginRateLimit("owner").allowed).toBe(false);
    vi.advanceTimersByTime(15 * MINUTE + 1);
    expect(checkLoginRateLimit("owner").allowed).toBe(true);
  });

  it("keeps the session in a cookie that scripts and other sites can't use", async () => {
    await expect(requirePageSession()).rejects.toThrow("redirected to /login");
    await expect(requireActionSession()).rejects.toBeInstanceOf(UnauthorizedError);

    const { token, expiresAt } = createSessionRecord(db, ownerId);
    await setSessionCookie(token, expiresAt);
    expect(jar.get(SESSION_COOKIE_NAME)?.options).toMatchObject({ httpOnly: true, sameSite: "lax", expires: expiresAt });
    expect((await requirePageSession()).username).toBe("owner");
    expect((await requireActionSession()).username).toBe("owner");

    await clearSessionCookie();
    expect(await getSession()).toBeNull();
    expect(validateSessionToken(db, token)).toBeNull(); // a copied cookie is dead too
    getDb().close(); // Windows can't delete the copy while the app's own connection is open
  });
});

it.each([
  ["/dues?filter=pending", "/dues?filter=pending"],
  [undefined, "/"],
  ["", "/"],
  ["/login", "/"],
  ["//evil.example", "/"],
  ["/\\evil.example", "/"],
  ["https://evil.example/dues", "/"],
  ["javascript:alert(1)", "/"],
  ["/dues\nSet-Cookie: a=b", "/"],
])("after sign-in, %j opens %j", (next, expected) => {
  expect(safeNextPath(next)).toBe(expected);
});

it("shows our own messages, and hides database errors and bugs", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(userMessage(new Error("Only 3 in stock."))).toBe("Only 3 in stock.");
  const hidden = "Could not save. Please try again.";
  expect(userMessage(Object.assign(new Error("UNIQUE constraint failed: main_item.item_id"), { code: "ERR_SQLITE_ERROR" }))).toBe(hidden);
  expect(userMessage(new TypeError("Cannot read properties of undefined"))).toBe(hidden);
  expect(userMessage("not an error")).toBe(hidden);
  expect(log).toHaveBeenCalledTimes(3);
  log.mockRestore();
});
