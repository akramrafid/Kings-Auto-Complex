import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb, runTransaction, type Db } from "@/lib/db";

export const SESSION_COOKIE_NAME = "kac_session";
const SESSION_TTL_DAYS = 30;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_PER_USER = 8;
const RATE_LIMIT_TOTAL = 40; // across all usernames, so trying many names doesn't get round the per-user limit

export interface SessionUser {
  id: number;
  username: string;
  displayName: string;
}

export class UnauthorizedError extends Error {
  constructor(message = "Authentication required") {
    super(message);
    this.name = "UnauthorizedError";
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

export async function checkLoginRateLimit(
  db: Db,
  username: string
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const cleanUser = username.trim().toLowerCase();

  const [userAgg, totalAgg] = await Promise.all([
    db.get<{ c: number; oldest: number | null }>(
      `SELECT COUNT(*) AS c, MIN(attempted_at) AS oldest
       FROM app_login_attempt
       WHERE username = ? AND attempted_at > ?`,
      cleanUser,
      cutoff
    ),
    db.get<{ c: number; oldest: number | null }>(
      `SELECT COUNT(*) AS c, MIN(attempted_at) AS oldest
       FROM app_login_attempt
       WHERE attempted_at > ?`,
      cutoff
    ),
  ]);

  if ((userAgg?.c ?? 0) >= RATE_LIMIT_PER_USER) {
    const oldest = userAgg?.oldest ?? now;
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

export async function recordFailedLogin(db: Db, username: string): Promise<void> {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const cleanUser = username.trim().toLowerCase();
  await db.run("DELETE FROM app_login_attempt WHERE attempted_at <= ?", cutoff);
  await db.run(
    "INSERT INTO app_login_attempt (username, attempted_at) VALUES (?, ?)",
    cleanUser,
    now
  );
}

export async function clearLoginRateLimit(db: Db, username: string): Promise<void> {
  const cleanUser = username.trim().toLowerCase();
  await db.run("DELETE FROM app_login_attempt WHERE username = ?", cleanUser);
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
  }>("SELECT id, username, password_hash, display_name FROM app_user WHERE username = ?", cleanUsername);

  if (!row) return null;
  if (!verifyPassword(password, row.password_hash)) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
  };
}

export async function createSessionRecord(
  db: Db,
  userId: number
): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  // Prune expired sessions opportunistically
  await db.run("DELETE FROM app_session WHERE expires_at <= ?", new Date().toISOString());
  await db.run(
    "INSERT INTO app_session (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
    tokenHash,
    userId,
    expiresAt.toISOString()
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
    expires_at: string;
  }>(
    `SELECT u.id, u.username, u.display_name, s.expires_at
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

  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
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
  if (newPassword.length < 8) {
    return { ok: false, error: "New password must be at least 8 characters long." };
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

export async function getSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const db = await getDb();
  return validateSessionToken(db, token);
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
 * Use in Server Actions & Route Handlers: throws UnauthorizedError if unauthenticated.
 */
export async function requireActionSession(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) {
    throw new UnauthorizedError();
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
