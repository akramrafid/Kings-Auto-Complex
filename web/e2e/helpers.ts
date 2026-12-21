import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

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

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Checks the open page against WCAG 2.2 AA in both themes, and for sideways scrolling at four widths. */
export async function checkAccessibleAndFits(page: Page, name: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: "reduce" }); // so colours aren't measured halfway through a fade
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
    const found = violations.map((v) => `${theme}: ${v.id} on ${v.nodes.map((n) => n.target.join(" ")).slice(0, 4).join(", ")}`);
    expect.soft(found).toEqual([]);
  }
  for (const width of [1366, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 768 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect.soft(overflow, `sideways scroll at ${width}px`).toBeLessThanOrEqual(0);
    if (process.env.SCREENSHOTS) {
      await page.screenshot({ path: `../docs/screenshots/after/${width}/${name}.png`, fullPage: true });
    }
  }
}
