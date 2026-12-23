import crypto from "node:crypto";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb, runTransaction, type Db } from "@/lib/db";
import { isMobileOrTabletHeaders } from "@/lib/device";

export const SESSION_COOKIE_NAME = "kac_session";
const SESSION_TTL_DAYS = 30;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_PER_KEY = 8; // see loginAttemptKey
const RATE_LIMIT_TOTAL = 200; // from everyone together: high enough that a few strangers can't lock the owner out
const UNKNOWN_USER_HASH = ["scrypt", "0".repeat(32), "0".repeat(128)].join("$");

/** Logins in the online database open the website, which anyone can reach, so they need a longer password. */
export const minPasswordLength = (): number => (process.env.TURSO_DATABASE_URL?.trim() ? 12 : 8);

export interface SessionUser {
  id: number;
  username: string;
  displayName: string;
  allowMobileWrite: boolean;
  readOnly: boolean;
}

export class UnauthorizedError extends Error {
  constructor(message = "Authentication required") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export class ReadOnlyModeError extends Error {
  constructor(
    message = "View-only mode on mobile devices. Use the shop PC to make changes."
  ) {
    super(message);
    this.name = "ReadOnlyModeError";
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

// Tokens are 256-bit random values, so a plain hash at rest is enough.
function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Whose wrong passwords are counted together. Online it is the visitor's address (Vercel sets this
 * header itself), so a stranger can only lock themselves out. On the shop PC everyone has the same
 * address, so it is the username.
 */
export async function loginAttemptKey(username: string): Promise<string> {
  const address = process.env.VERCEL === "1" ? (await headers()).get("x-real-ip") : null;
  return address ? `address ${address}` : username.trim().toLowerCase();
}

export async function checkLoginRateLimit(
  db: Db,
  key: string
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;

  const [keyAgg, totalAgg] = await Promise.all([
    db.get<{ c: number; oldest: number | null }>(
      `SELECT COUNT(*) AS c, MIN(attempted_at) AS oldest
       FROM app_login_attempt
       WHERE username = ? AND attempted_at > ?`,
      key,
      cutoff
    ),
    db.get<{ c: number; oldest: number | null }>(
      `SELECT COUNT(*) AS c, MIN(attempted_at) AS oldest
       FROM app_login_attempt
       WHERE attempted_at > ?`,
      cutoff
    ),
  ]);

  if ((keyAgg?.c ?? 0) >= RATE_LIMIT_PER_KEY) {
    const oldest = keyAgg?.oldest ?? now;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000)),
    };
  }

  if ((totalAgg?.c ?? 0) >= RATE_LIMIT_TOTAL) {
    const oldest = totalAgg?.oldest ?? now;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000)),
    };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordFailedLogin(db: Db, key: string): Promise<void> {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  await db.run("DELETE FROM app_login_attempt WHERE attempted_at <= ?", cutoff);
  await db.run(
    "INSERT INTO app_login_attempt (username, attempted_at) VALUES (?, ?)",
    key,
    now
  );
}

export async function clearLoginRateLimit(db: Db, key: string): Promise<void> {
  await db.run("DELETE FROM app_login_attempt WHERE username = ?", key);
}

/** The login's `next` target, or "/" unless it is a path on this site. */
export function safeNextPath(next: string | undefined): string {
  if (!next || /[\\\x00-\x1f]/.test(next)) return "/";
  const url = URL.parse(next, "http://internal.invalid");
  if (!url || url.origin !== "http://internal.invalid") return "/";
  if (url.pathname.startsWith("//") || url.pathname === "/login") return "/";
  return url.pathname + url.search;
}

export async function authenticateCredentials(
  db: Db,
  username: string,
  password: string
): Promise<SessionUser | null> {
  const cleanUsername = username.trim().toLowerCase();
  const row = await db.get<{
    id: number;
    username: string;
    password_hash: string;
    display_name: string;
    allow_mobile_write: number | null;
  }>(
    "SELECT id, username, password_hash, display_name, allow_mobile_write FROM app_user WHERE username = ?",
    cleanUsername
  );

  // Checked even for an unknown name, so the answer's speed doesn't reveal which names exist
  const isRight = verifyPassword(password, row?.password_hash ?? UNKNOWN_USER_HASH);
  if (!row || !isRight) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    allowMobileWrite: Number(row.allow_mobile_write ?? 0) === 1,
    readOnly: false,
  };
}

export async function createSessionRecord(
  db: Db,
  userId: number,
  options?: { readOnly?: boolean }
): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  const readOnlyFlag = options?.readOnly ? 1 : 0;

  // Prune expired sessions opportunistically
  await db.run("DELETE FROM app_session WHERE expires_at <= ?", new Date().toISOString());
  await db.run(
    "INSERT INTO app_session (token_hash, user_id, expires_at, read_only) VALUES (?, ?, ?, ?)",
    tokenHash,
    userId,
    expiresAt.toISOString(),
    readOnlyFlag
  );

  return { token, expiresAt };
}

export async function deleteSessionByToken(db: Db, token: string): Promise<void> {
  const tokenHash = hashSessionToken(token);
  await db.run("DELETE FROM app_session WHERE token_hash = ?", tokenHash);
}

export async function validateSessionToken(db: Db, token: string): Promise<SessionUser | null> {
  if (!token || token.length < 32) return null;
  const tokenHash = hashSessionToken(token);
  const row = await db.get<{
    id: number;
    username: string;
    display_name: string;
    allow_mobile_write: number | null;
    expires_at: string;
    read_only: number | null;
  }>(
    `SELECT u.id, u.username, u.display_name, u.allow_mobile_write, s.expires_at, s.read_only
     FROM app_session s
     JOIN app_user u ON u.id = s.user_id
     WHERE s.token_hash = ?`,
    tokenHash
  );

  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await db.run("DELETE FROM app_session WHERE token_hash = ?", tokenHash);
    return null;
  }

  const allowMobileWrite = Number(row.allow_mobile_write ?? 0) === 1;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    allowMobileWrite,
    readOnly: allowMobileWrite ? false : Number(row.read_only ?? 0) === 1,
  };
}

export async function changeUserPassword(
  db: Db,
  userId: number,
  currentPassword: string,
  newPassword: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const row = await db.get<{ password_hash: string }>(
    "SELECT password_hash FROM app_user WHERE id = ?",
    userId
  );
  if (!row) {
    return { ok: false, error: "Account not found." };
  }
  if (!verifyPassword(currentPassword, row.password_hash)) {
    return { ok: false, error: "Current password is incorrect." };
  }
  if (newPassword.length < minPasswordLength()) {
    return { ok: false, error: `New password must be at least ${minPasswordLength()} characters long.` };
  }
  const newHash = hashPassword(newPassword);
  await runTransaction(db, async (tx) => {
    await tx.run(
      "UPDATE app_user SET password_hash = ?, updated_at = datetime('now') WHERE id = ?",
      newHash,
      userId
    );
    await tx.run("DELETE FROM app_session WHERE user_id = ?", userId); // sign out every browser
  });
  return { ok: true };
}

const getSessionCached = cache(async (): Promise<SessionUser | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const db = await getDb();
  const session = await validateSessionToken(db, token);
  if (!session) return null;
  const reqHeaders = await headers();
  const readOnly = session.allowMobileWrite
    ? false
    : session.readOnly || isMobileOrTabletHeaders(reqHeaders);
  return readOnly === session.readOnly ? session : { ...session, readOnly };
});

export async function getSession(): Promise<SessionUser | null> {
  return getSessionCached();
}

/**
 * Use in Server Component pages: redirects to /login if unauthenticated.
 */
export async function requirePageSession(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }
  return session;
}

/**
 * Use in write-only Server Component pages (create/edit/pay/move):
 * redirects mobile/tablet view-only sessions to the corresponding read-only page.
 */
export async function requireWritePageSession(fallbackPath = "/"): Promise<SessionUser> {
  const session = await requirePageSession();
  if (session.readOnly) {
    redirect(fallbackPath);
  }
  return session;
}

/**
 * Use in mutating Server Actions & Route Handlers:
 * throws UnauthorizedError if unauthenticated, or ReadOnlyModeError on mobile/tablet sessions.
 */
export async function requireActionSession(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) {
    throw new UnauthorizedError();
  }
  if (session.readOnly) {
    throw new ReadOnlyModeError();
  }
  return session;
}

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const cookieStore = await cookies();
  const isSecure =
    process.env.COOKIE_SECURE === "true" ||
    (process.env.VERCEL === "1" && process.env.COOKIE_SECURE !== "false");

  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecure,
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    const db = await getDb();
    await deleteSessionByToken(db, token);
  }
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function hasAnyOwnerAccount(db: Db): Promise<boolean> {
  const row = await db.get<{ c: number }>("SELECT COUNT(*) as c FROM app_user");
  return (row?.c ?? 0) > 0;
}
