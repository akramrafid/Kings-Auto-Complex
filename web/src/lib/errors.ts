/** A message safe to show the user: our own errors as written, database errors as a plain sentence. */
export function userMessage(err: unknown): string {
  if (err instanceof Error && !("code" in err)) return err.message;
  console.error(err);
  return "Could not save. Please try again.";
}
