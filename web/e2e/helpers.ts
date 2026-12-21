import type { Locator, Page } from "@playwright/test";

export const LOGIN_STATE = "../data/scratch/e2e-login.json";
export const PASSWORD = "e2e-only-password";

export async function signIn(page: Page, username = "e2e", password = PASSWORD): Promise<void> {
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Today at the shop, as YYYY-MM-DD. */
export const today = (): string => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());

/** "৳ 1,23,456.00" -> 123456 */
export async function amount(cell: Locator): Promise<number> {
  return Number((await cell.innerText()).replace(/[^\d.-]/g, ""));
}

/** Counts window.print() calls instead of opening the print dialog. */
export async function countPrints(page: Page): Promise<() => number> {
  let prints = 0;
  await page.addInitScript(() => {
    window.print = () => console.info("print dialog");
  });
  page.on("console", (message) => {
    if (message.text() === "print dialog") prints += 1;
  });
  return () => prints;
}

export async function printedPages(page: Page): Promise<number> {
  const pdf = await page.pdf({ format: "A4", printBackground: true });
  return pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g)?.length ?? 0;
}
