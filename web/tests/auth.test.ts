import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  authenticateCredentials,
  changeUserPassword,
  checkLoginRateLimit,
  clearLoginRateLimit,
  clearSessionCookie,
  createSessionRecord,
  getSession,
  hashPassword,
  loginAttemptKey,
  ReadOnlyModeError,
  recordFailedLogin,
  requireActionSession,
  requirePageSession,
  requireWritePageSession,
  safeNextPath,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  UnauthorizedError,
  validateSessionToken,
} from "@/lib/auth";
import { getDb, type Db } from "@/lib/db";
import { isMobileOrTabletHeaders } from "@/lib/device";
import { userMessage } from "@/lib/errors";
import { proxy } from "@/proxy";
import { copyOfAnonDb } from "./anon-db";

const jar = vi.hoisted(() => new Map<string, { value: string; options?: Record<string, unknown> }>());
const visitor = vi.hoisted(() => ({ address: "203.0.113.5", userAgent: "" }));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers(
      visitor.userAgent
        ? { "x-real-ip": visitor.address, "user-agent": visitor.userAgent }
        : { "x-real-ip": visitor.address }
    ),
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
  let db: Db;
  let close: () => Promise<void>;
  let ownerId: number;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-21T04:00:00Z") });
    const copy = await copyOfAnonDb();
    ({ db, close } = copy);
    for (const [name, value] of Object.entries(copy.env)) vi.stubEnv(name, value);
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("COOKIE_SECURE", "");
    const inserted = await db.run(
      "INSERT INTO app_user (username, password_hash, display_name) VALUES ('owner', ?, 'Owner')",
      hashPassword(PASSWORD)
    );
    ownerId = inserted.lastInsertRowid;
    visitor.userAgent = "";
    jar.clear();
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    await close();
  });

  it("accepts the right password only, and never stores it", async () => {
    expect(await authenticateCredentials(db, " Owner ", PASSWORD)).toMatchObject({ id: ownerId, username: "owner" });
    expect(await authenticateCredentials(db, "owner", "wrong-password")).toBeNull();
    expect(await authenticateCredentials(db, "nobody", PASSWORD)).toBeNull();
    const row = (await db.get<{ password_hash: string }>("SELECT password_hash FROM app_user"))!;
    expect(row.password_hash).not.toContain(PASSWORD);
    expect(hashPassword(PASSWORD)).not.toBe(row.password_hash); // salted
  });

  it("keeps a session for 30 days, storing only a hash of its token", async () => {
    const { token } = await createSessionRecord(db, ownerId);
    expect((await validateSessionToken(db, token))?.username).toBe("owner");
    expect(await validateSessionToken(db, "0".repeat(64))).toBeNull();
    expect(JSON.stringify(await db.all("SELECT * FROM app_session"))).not.toContain(token);
    vi.advanceTimersByTime(29 * DAY);
    expect(await validateSessionToken(db, token)).not.toBeNull();
    vi.advanceTimersByTime(2 * DAY);
    expect(await validateSessionToken(db, token)).toBeNull();
    expect(await db.get("SELECT COUNT(*) AS c FROM app_session")).toEqual({ c: 0 });
  });

  it("changes the password only with the current one, and signs out every browser", async () => {
    const { token } = await createSessionRecord(db, ownerId);
    expect(await changeUserPassword(db, ownerId, "wrong-password", "new-password")).toEqual({
      ok: false,
      error: "Current password is incorrect.",
    });
    expect(await changeUserPassword(db, ownerId, PASSWORD, "short")).toMatchObject({ ok: false });
    expect(await validateSessionToken(db, token)).not.toBeNull();
    expect(await changeUserPassword(db, ownerId, PASSWORD, "new-password")).toEqual({ ok: true });
    expect(await validateSessionToken(db, token)).toBeNull();
    expect(await authenticateCredentials(db, "owner", PASSWORD)).toBeNull();
    expect(await authenticateCredentials(db, "owner", "new-password")).not.toBeNull();
  });

  it("locks a username for 15 minutes after 8 wrong passwords, and everyone after 200", async () => {
    for (let i = 0; i < 8; i++) await recordFailedLogin(db, "guessed");
    expect(await checkLoginRateLimit(db, "guessed")).toEqual({ allowed: false, retryAfterSeconds: 15 * 60 });
    expect((await checkLoginRateLimit(db, "owner")).allowed).toBe(true);
    await clearLoginRateLimit(db, "guessed");
    expect((await checkLoginRateLimit(db, "guessed")).allowed).toBe(true);
    await db.batch(
      Array.from({ length: 200 }, (_, i) => ({
        sql: "INSERT INTO app_login_attempt (username, attempted_at) VALUES (?, ?)",
        args: [`name-${i}`, Date.now()],
      }))
    );
    expect((await checkLoginRateLimit(db, "owner")).allowed).toBe(false);
    vi.advanceTimersByTime(15 * MINUTE + 1);
    expect((await checkLoginRateLimit(db, "owner")).allowed).toBe(true);
  });

  it("online, lets a stranger lock out only themselves", async () => {
    expect(await loginAttemptKey(" Owner ")).toBe("owner"); // on the shop PC everyone has the same address
    vi.stubEnv("VERCEL", "1");
    const stranger = await loginAttemptKey("owner");
    for (let i = 0; i < 8; i++) await recordFailedLogin(db, stranger);
    expect((await checkLoginRateLimit(db, await loginAttemptKey("someone-else"))).allowed).toBe(false);
    visitor.address = "198.51.100.7";
    expect((await checkLoginRateLimit(db, await loginAttemptKey("owner"))).allowed).toBe(true);
  });

  it("asks for a longer new password online", async () => {
    vi.stubEnv("TURSO_DATABASE_URL", "");
    expect(await changeUserPassword(db, ownerId, PASSWORD, "seven77")).toEqual({ ok: false, error: "New password must be at least 8 characters long." });
    vi.stubEnv("TURSO_DATABASE_URL", "libsql://shop.example");
    expect(await changeUserPassword(db, ownerId, PASSWORD, "elevenchars")).toEqual({ ok: false, error: "New password must be at least 12 characters long." });
    expect(await changeUserPassword(db, ownerId, PASSWORD, "twelve-chars")).toEqual({ ok: true });
  });

  it("keeps the session in a cookie that scripts and other sites can't use, and enables Secure on Vercel", async () => {
    await expect(requirePageSession()).rejects.toThrow("redirected to /login");
    await expect(requireActionSession()).rejects.toBeInstanceOf(UnauthorizedError);

    const { token, expiresAt } = await createSessionRecord(db, ownerId);
    await setSessionCookie(token, expiresAt);
    expect(jar.get(SESSION_COOKIE_NAME)?.options).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      expires: expiresAt,
    });
    expect((await requirePageSession()).username).toBe("owner");
    expect((await requireActionSession()).username).toBe("owner");

    vi.stubEnv("VERCEL", "1");
    await setSessionCookie(token, expiresAt);
    expect(jar.get(SESSION_COOKIE_NAME)?.options).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      secure: true,
    });

    await clearSessionCookie();
    expect(await getSession()).toBeNull();
    expect(await validateSessionToken(db, token)).toBeNull(); // a copied cookie is dead too
    await (await getDb()).close(); // Windows can't delete the copy while the app's own connection is open
  });

  it("locks mobile and tablet sessions to view-only and blocks writes", async () => {
    expect(
      isMobileOrTabletHeaders(
        new Headers({
          "user-agent":
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
        })
      )
    ).toBe(true);
    expect(
      isMobileOrTabletHeaders(
        new Headers({
          "user-agent":
            "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
        })
      )
    ).toBe(true);
    expect(
      isMobileOrTabletHeaders(new Headers({ "sec-ch-ua-mobile": "?1" }))
    ).toBe(true);
    expect(
      isMobileOrTabletHeaders(
        new Headers({
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        })
      )
    ).toBe(false);

    const { token, expiresAt } = await createSessionRecord(db, ownerId, { readOnly: true });
    const validated = await validateSessionToken(db, token);
    expect(validated?.readOnly).toBe(true);

    await setSessionCookie(token, expiresAt);
    expect((await requirePageSession()).readOnly).toBe(true);
    await expect(requireWritePageSession("/sales")).rejects.toThrow("redirected to /sales");
    await expect(requireActionSession()).rejects.toBeInstanceOf(ReadOnlyModeError);
    expect(userMessage(new ReadOnlyModeError())).toContain("View-only mode on mobile");

    await clearSessionCookie();
    await (await getDb()).close();
  });

  it("grants full write access on mobile devices to accounts with allow_mobile_write = 1", async () => {
    const mobileUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
    const fullAdmin = await db.run(
      "INSERT INTO app_user (username, password_hash, display_name, allow_mobile_write) VALUES ('rafsun', ?, 'Rafsun', 1)",
      hashPassword(PASSWORD)
    );
    const authUser = await authenticateCredentials(db, "Rafsun", PASSWORD);
    expect(authUser).toMatchObject({
      id: fullAdmin.lastInsertRowid,
      username: "rafsun",
      allowMobileWrite: true,
      readOnly: false,
    });

    visitor.userAgent = mobileUa;
    const { token, expiresAt } = await createSessionRecord(db, fullAdmin.lastInsertRowid, {
      readOnly: false,
    });
    await setSessionCookie(token, expiresAt);

    const pageSession = await requirePageSession();
    expect(pageSession.allowMobileWrite).toBe(true);
    expect(pageSession.readOnly).toBe(false);
    expect((await requireWritePageSession("/sales")).username).toBe("rafsun");
    expect((await requireActionSession()).username).toBe("rafsun");

    // Standard owner on the exact same mobile device remains locked to view-only
    await clearSessionCookie();
    const ownerSession = await createSessionRecord(db, ownerId, { readOnly: true });
    await setSessionCookie(ownerSession.token, ownerSession.expiresAt);
    expect((await requirePageSession()).readOnly).toBe(true);
    await expect(requireActionSession()).rejects.toBeInstanceOf(ReadOnlyModeError);

    await clearSessionCookie();
    await (await getDb()).close();
  });
});

describe("host guard in proxy", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("blocks non-local hosts locally, allows Vercel domains when VERCEL=1, and honors ALLOWED_HOSTS", () => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("ALLOWED_HOSTS", "");
    const localReq = new NextRequest("http://127.0.0.1:3000/login", { headers: { host: "127.0.0.1:3000" } });
    expect(proxy(localReq).status).toBe(200);

    const evilReq = new NextRequest("http://evil.example/login", { headers: { host: "evil.example" } });
    expect(proxy(evilReq).status).toBe(400);

    vi.stubEnv("VERCEL", "1");
    const vercelReq = new NextRequest("https://kings-auto.vercel.app/login", {
      headers: { host: "kings-auto.vercel.app" },
    });
    expect(proxy(vercelReq).status).toBe(200);

    vi.stubEnv("ALLOWED_HOSTS", "shop.kingsauto.com");
    expect(proxy(vercelReq).status).toBe(400);
    const customReq = new NextRequest("https://shop.kingsauto.com/login", {
      headers: { host: "shop.kingsauto.com" },
    });
    expect(proxy(customReq).status).toBe(200);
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
