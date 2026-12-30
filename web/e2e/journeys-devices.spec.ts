import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { LOGIN_STATE, printedPages, signIn } from "./helpers";

const main = (page: Page) => page.locator("main");
const SYNC = { timeout: 15_000 }; // an open sheet asks for changes every 10 seconds
async function pick(page: Page, label: string, optionName: string | RegExp) {
  await page.getByLabel(label).click();
  await page.getByRole("option", { name: optionName }).first().click();
}

test("two laptops share one open sheet, a new service and an edited invoice", async ({ page, browser }, testInfo) => {
  test.setTimeout(120_000);
  const second = await (await browser.newContext({ storageState: LOGIN_STATE })).newPage();
  await page.goto("/sales/new");
  await second.goto("/sales/new");

  // A row that isn't paid yet used to stay in the first laptop's browser
  await page.getByLabel("Row 1 Car Name").fill("Lexus Shared");
  await pick(page, "Row 1 Vehicle Color", "Black");
  await pick(page, "Row 1 Staff", "Sumon Sarkar");
  await expect(second.getByLabel("Row 1 Car Name")).toHaveValue("Lexus Shared", SYNC);

  // A service that isn't in the list is added from here, then given another price
  await page.getByLabel("Row 1 Service").click();
  await page.getByRole("button", { name: "Add new service" }).click();
  const service = page.getByRole("dialog", { name: "Add New Service" });
  await service.getByLabel(/Service Name/).fill("Sunroof Repair");
  await service.getByLabel(/Price/).fill("1200");
  await service.getByRole("button", { name: "Add Service" }).click();
  await expect(page.getByLabel("Row 1 Gross Total")).toHaveValue("1200");
  await page.getByLabel("Row 1 Service").click();
  await page.getByRole("button", { name: "Edit Sunroof Repair" }).click();
  await page.getByRole("dialog", { name: "Edit Service" }).getByLabel(/Price/).fill("1500");
  await page.getByRole("button", { name: "Save Service" }).click();
  await expect(page.getByLabel("Row 1 Gross Total")).toHaveValue("1500");

  // The second laptop marks it paid; the first one shows it as counted, and both show the day's figures
  await expect(second.getByLabel("Row 1 Gross Total")).toHaveValue("1500", SYNC);
  await pick(second, "Row 1 Payment Status", "Cash Paid");
  await expect(main(second).getByText("Counted", { exact: true })).toHaveCount(1);
  await expect(main(page).getByText("Counted", { exact: true })).toHaveCount(1, SYNC);
  for (const label of ["Total Sales", "Total Expenses", "Today's Net Profit"]) {
    await expect(main(page)).toContainText(new RegExp(label, "i"));
  }

  // The invoice: one page on any screen, a one-page download, no staff, and its changes reach both laptops
  await page.getByRole("button", { name: "Print customer bill for row 1" }).click();
  const invoice = page.getByRole("dialog", { name: /Editable Customer Bill/ });
  await expect(invoice).not.toContainText(/served by|staff/i);
  await invoice.getByLabel("Discount amount in taka").fill("100");
  await invoice.getByLabel("Item 1 rate").fill("1600");
  await expect(invoice.getByLabel("Amount paid")).toHaveValue("1500.00");
  await invoice.getByLabel("Payment", { exact: true }).click();
  await expect(page.getByRole("option", { name: "Due", exact: true })).toHaveCount(0); // needs a reference and photo
  await page.keyboard.press("Escape"); // closes the menu, not the invoice
  await expect(page.getByRole("option")).toHaveCount(0);
  await expect(invoice).toBeVisible();
  await invoice.getByLabel("Payment", { exact: true }).click();
  await page.getByRole("option", { name: "Accounts Pay" }).click();
  await invoice.getByLabel("Account holder").click();
  await page.getByRole("option", { name: "Karim" }).click();
  await expect(invoice.getByLabel("Amount paid")).toHaveValue("1500.00");
  // Customer name is mandatory before printing or downloading
  const customerInput = invoice.getByLabel("Customer", { exact: true });
  await invoice.getByRole("button", { name: "Download" }).click();
  await expect(invoice.getByRole("alert")).toContainText("Customer's name is required");
  await expect(customerInput).toHaveAttribute("aria-invalid", "true");
  await customerInput.fill("Mr. Tanvir Ahmed");
  await expect(customerInput).not.toHaveAttribute("aria-invalid", "true");
  if (process.env.SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath("invoice.png") });
  const download = page.waitForEvent("download", { timeout: 30_000 });
  await invoice.getByRole("button", { name: "Download" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^Kings-Auto-Invoice-\d+\.pdf$/);
  const saved = testInfo.outputPath("invoice.pdf");
  await file.saveAs(saved);
  const pdf = fs.readFileSync(saved);
  expect(pdf.length).toBeGreaterThan(20_000); // a drawn bill, not an empty sheet
  expect(pdf.toString("latin1").match(/\/Type \/Page /g)).toHaveLength(1);
  for (const [width, height] of [[390, 844], [820, 1180], [1366, 768]] as const) {
    await page.setViewportSize({ width, height });
    expect(await printedPages(page)).toBe(1);
  }
  await invoice.getByRole("button", { name: "Close bill print studio" }).click();
  await expect(invoice).toBeHidden();
  await expect(page.getByLabel("Row 1 Gross Total")).toHaveValue(/^1600(\.00)?$/);
  await expect(second.getByLabel("Row 1 Gross Total")).toHaveValue(/^1600(\.00)?$/, SYNC);
  await expect(page.getByLabel("Row 1 Payment Status")).toContainText("Accounts Pay");

  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("dialog")).toContainText("৳ 1,500.00");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/sales?tab=today");
  await expect(second.getByLabel("Row 1 Car Name")).toHaveValue("", SYNC); // closed on both

  // The same from the ledger, for a bill that is already closed
  const row = main(page).locator("tr", { hasText: "Lexus Shared" });
  await row.getByRole("button", { name: /^Print invoice/ }).click();
  await invoice.getByLabel("Vehicle").fill("Lexus Renamed");
  await invoice.getByRole("button", { name: "Save Changes" }).click();
  await expect(invoice.getByRole("button", { name: "Save Changes" })).toHaveCount(0);
  await invoice.getByRole("button", { name: "Close bill print studio" }).click();
  await expect(main(page).locator("tr", { hasText: "Lexus Renamed" })).toHaveCount(1);
  await page.goto("/cars");
  await expect(main(page)).toContainText("Lexus Renamed");
  await second.context().close();
});

test("expenses typed on one laptop show on the other", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const second = await (await browser.newContext({ storageState: LOGIN_STATE })).newPage();
  await page.goto("/expenses/new");
  await second.goto("/expenses/new");
  await page.getByLabel("Row 1 Expense Name").fill("Shared rent");
  await expect(second.getByLabel("Row 1 Expense Name")).toHaveValue("Shared rent", SYNC);
  await second.getByLabel("Row 1 Amount").fill("40");
  await expect(page.getByLabel("Row 1 Amount")).toHaveValue("40", SYNC);
  await page.getByRole("button", { name: "Confirm & Save" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save Expenses" }).click();
  await expect(main(page).getByText("Shared rent")).toHaveCount(1);
  await expect(second.getByLabel("Row 1 Expense Name")).toHaveValue("", SYNC);
  await second.context().close();
});

test("a fully paid due keeps its installments", async ({ page }) => {
  await page.goto("/dues");
  await page.getByRole("link", { name: /Fully Paid/ }).first().click();
  const paid = main(page).locator("tbody tr", { hasText: "Nissan X-Trail" }).first();
  await expect(paid).toBeVisible();
  await expect(main(page)).toContainText("Installment 1");
  await expect(main(page)).toContainText("Installment 2");
});

test("a phone that asks for the desktop site is still view-only, unless it is Rafsun's account", async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 980, height: 1800 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.goto("/login");
  await signIn(page);
  await expect(page.getByRole("note", { name: "Mobile view-only mode active" })).toBeVisible();
  for (const url of ["/api/sheets/sales", "/api/sheets/expenses"]) {
    const answer = await page.request.post(url, { data: { date: "2026-12-24", setDate: false, rows: [], removed: [] } });
    expect(answer.status()).toBe(403);
  }
  await context.clearCookies();
  await page.goto("/login?next=/sales/new");
  await signIn(page, "e2e-mobile-admin");
  await expect(page).toHaveURL("/sales/new");
  await context.close();
});
