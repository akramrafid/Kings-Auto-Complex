import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";

export const SESSION_COOKIE_NAME = "kac_session";
const SESSION_TTL_DAYS = 30;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 8;

const loginAttempts = new Map<string, number[]>();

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

function hashSessionToken(token: string): string {
  const secret = process.env.SESSION_SECRET?.trim() || "kings-auto-local-fallback-key";
  return crypto.createHmac("sha256", secret).update(token).digest("hex");
}

export function checkLoginRateLimit(key: string): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  const recent = (loginAttempts.get(key) ?? []).filter((ts) => ts > windowStart);
  loginAttempts.set(key, recent);

  if (recent.length >= RATE_LIMIT_MAX_ATTEMPTS) {
    const oldest = recent[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSeconds };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordFailedLogin(key: string): void {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  const recent = (loginAttempts.get(key) ?? []).filter((ts) => ts > windowStart);
  recent.push(now);
  loginAttempts.set(key, recent);
}

export function clearLoginRateLimit(key: string): void {
  loginAttempts.delete(key);
}

export function upsertOwnerUser(
  db: DatabaseSync,
  username: string,
  password: string,
  displayName = "Shop Owner"
): void {
  const cleanUsername = username.trim().toLowerCase();
  const passwordHash = hashPassword(password);
  const existing = db
    .prepare("SELECT id FROM app_user WHERE username = ?")
    .get(cleanUsername) as { id: number } | undefined;

  if (existing) {
    db.prepare(
      "UPDATE app_user SET password_hash = ?, display_name = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(passwordHash, displayName.trim() || "Shop Owner", existing.id);
  } else {
    db.prepare(
      "INSERT INTO app_user (username, password_hash, display_name) VALUES (?, ?, ?)"
    ).run(cleanUsername, passwordHash, displayName.trim() || "Shop Owner");
  }
}

export function authenticateCredentials(
  db: DatabaseSync,
  username: string,
  password: string
): SessionUser | null {
  const cleanUsername = username.trim().toLowerCase();
  const row = db
    .prepare("SELECT id, username, password_hash, display_name FROM app_user WHERE username = ?")
    .get(cleanUsername) as
    | { id: number; username: string; password_hash: string; display_name: string }
    | undefined;

  if (!row) return null;
  if (!verifyPassword(password, row.password_hash)) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
  };
}

export function createSessionRecord(db: DatabaseSync, userId: number): { token: string; expiresAt: Date } {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  // Prune expired sessions opportunistically
  db.prepare("DELETE FROM app_session WHERE expires_at <= ?").run(new Date().toISOString());
  db.prepare("INSERT INTO app_session (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(
    tokenHash,
    userId,
    expiresAt.toISOString()
  );

  return { token, expiresAt };
}

export function deleteSessionByToken(db: DatabaseSync, token: string): void {
  const tokenHash = hashSessionToken(token);
  db.prepare("DELETE FROM app_session WHERE token_hash = ?").run(tokenHash);
}

export function validateSessionToken(db: DatabaseSync, token: string): SessionUser | null {
  if (!token || token.length < 32) return null;
  const tokenHash = hashSessionToken(token);
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.display_name, s.expires_at
       FROM app_session s
       JOIN app_user u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as
    | { id: number; username: string; display_name: string; expires_at: string }
    | undefined;

  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare("DELETE FROM app_session WHERE token_hash = ?").run(tokenHash);
    return null;
  }

  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
  };
}

export function changeUserPassword(
  db: DatabaseSync,
  userId: number,
  currentPassword: string,
  newPassword: string
): { ok: true } | { ok: false; error: string } {
  const row = db
    .prepare("SELECT password_hash FROM app_user WHERE id = ?")
    .get(userId) as { password_hash: string } | undefined;
  if (!row) {
    return { ok: false, error: "Account not found." };
  }
  if (!verifyPassword(currentPassword, row.password_hash)) {
    return { ok: false, error: "Current password is incorrect." };
  }
  if (newPassword.length < 6) {
    return { ok: false, error: "New password must be at least 6 characters long." };
  }
  const newHash = hashPassword(newPassword);
  db.prepare(
    "UPDATE app_user SET password_hash = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(newHash, userId);
  return { ok: true };
}

export async function getSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const db = getDb();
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
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE === "true",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    const db = getDb();
    deleteSessionByToken(db, token);
  }
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export function hasAnyOwnerAccount(db: DatabaseSync): boolean {
  const row = db.prepare("SELECT COUNT(*) as c FROM app_user").get() as { c: number };
  return row.c > 0;
}
