import { ReadOnlyModeError } from "@/lib/auth";

/** A message safe to show the user: domain errors as written; database/filesystem errors masked cleanly. */
export function userMessage(err: unknown): string {
  if (err instanceof ReadOnlyModeError) {
    return err.message;
  }
  if (
    err instanceof Error &&
    err.constructor === Error &&
    !("code" in err) &&
    !/sqlite|database|turso|libsql|enoent|eacc|DATABASE_PATH|TURSO_DATABASE_URL/i.test(err.message)
  ) {
    return err.message;
  }
  console.error(err);
  return "Could not save. Please try again.";
}
