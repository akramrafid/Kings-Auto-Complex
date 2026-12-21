import { expect, test, type Page } from "@playwright/test";
import { amount, signIn, today } from "./helpers";

const main = (page: Page) => page.locator("main");
const memoRows = (page: Page, memo: string) => main(page).locator("tr", { hasText: memo });

/** This month's grand totals on the monthly statement: sales, expenses, salaries, dues received, profit. */
async function statement(page: Page): Promise<number[]> {
  const day = today();
  await page.goto(`/reports/monthly?start=${day.slice(0, 8)}01&end=${day}`);
  const cells = main(page).locator("tfoot").first().locator("td.num");
  await expect(cells.first()).toBeVisible();
  return Promise.all((await cells.all()).map(amount));
}

test("a memo typed only on the keyboard reaches the list, the dues and the statement", async ({ page }) => {
  const [sales = 0, , , dues = 0] = await statement(page);
  await page.goto("/sales/new");
  const memo = (await main(page).getByText(/^#\d+$/).innerText()).trim();
  const { keyboard } = page;
  const tab = async (times = 1) => {
    for (let i = 0; i < times; i++) await keyboard.press("Tab");
  };

  await expect(page.getByLabel("Row 1 Staff")).toBeFocused();
  await tab();
  await keyboard.type("01712345678");
  await tab();
  await keyboard.type("Toyota Axio");
  await tab();
  await keyboard.type("white");
  await tab();
  await keyboard.type("Metro-Ga 11-0001");
  await tab();
  await keyboard.type("Full Wash (Sedan)"); // ৳500
  await tab(2);
  await keyboard.type("10"); // % discount
  await tab(2);
  await keyboard.type("Cash");
  await keyboard.press("Alt+a");
  await expect(page.getByLabel("Row 2 Service")).toBeFocused();
  await keyboard.type("Half Wash (Sedan)"); // ৳350, same car carried over
  await tab(4);
  await keyboard.type("bKash");
  await keyboard.press("Alt+a");
  await expect(page.getByLabel("Row 3 Service")).toBeFocused();
  await keyboard.type("Full Wash (SUV)"); // ৳700, left unpaid
  await expect(page.getByLabel("Row 1 Customer Mobile")).toHaveValue("01712345678");
  await expect(page.getByLabel("Row 1 Amount Paid")).toHaveValue("450.00");
  await keyboard.press("Control+Enter");
  await expect(page.getByRole("dialog")).toContainText("৳ 800.00 and creating ৳ 700.00 in customer dues");
  await keyboard.press("Enter");

  await expect(page).toHaveURL("/sales?tab=today");
  await expect(main(page).getByText("Toyota Axio")).toHaveCount(3);
  await expect(main(page)).toContainText("৳ 800.00");

  await page.goto("/sales?tab=all&mobile=01712345678&reg=11-0001");
  await expect(main(page).getByText("Toyota Axio")).toHaveCount(3);

  await page.goto("/dues");
  const due = memoRows(page, memo);
  await due.getByRole("spinbutton").fill("200");
  await due.getByRole("button", { name: "Receive" }).click();
  await expect(due).toContainText("৳ 500.00");
  await due.getByRole("button", { name: "Full" }).click();
  await due.getByRole("button", { name: "Receive" }).click();
  await expect(due).toHaveCount(0);

  const after = await statement(page);
  expect(after[0]).toBe(sales + 800);
  expect(after[3]).toBe(dues + 700);
});

test("a memo refuses gaps, and takes a custom colour, a part payment and removed rows", async ({ page }) => {
  await page.goto("/sales/new");
  await expect(page.getByLabel("Sale Date")).toHaveValue(today());
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("status").first()).toContainText("Complete all highlighted");
  await expect(page.getByLabel("Row 1 Car Name")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("dialog")).toBeHidden();

  await page.getByLabel("Row 1 Car Name").fill("Toyota Noah");
  const colour = page.getByLabel("Row 1 Vehicle Color");
  await expect(colour.locator("option")).toHaveCount(19); // "Color", 17 presets, custom
  await colour.selectOption("__custom__");
  await colour.fill("Champagne");
  await page.getByLabel("Row 1 Service").selectOption("7"); // Full Wash (Sedan), ৳500
  await page.getByLabel("Row 1 Payment Status").selectOption("cash");
  await page.getByLabel("Row 1 Amount Paid").fill("200");
  await page.getByRole("button", { name: "Add Row" }).click();
  await page.getByRole("button", { name: "Add Row" }).click();
  await page.getByLabel("Row 3 Service").selectOption("8"); // Full Wash (SUV)
  await page.getByRole("button", { name: "Remove row 2" }).click();
  await expect(page.getByLabel("Row 2 Service")).toHaveValue("8"); // the old row 3
  await page.getByRole("button", { name: "Remove row 2" }).click();
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("dialog")).toContainText("1 service row(s)");
  await expect(page.getByRole("dialog")).toContainText("৳ 200.00 and creating ৳ 300.00 in customer dues");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/sales?tab=today");
  await expect(main(page).locator("tr", { hasText: "Toyota Noah" })).toContainText("Champagne");
});

test("a due can't be collected twice over, and a sale is deleted only after asking", async ({ page }) => {
  await page.goto("/dues");
  const due = main(page).locator("tbody tr").filter({ has: page.getByRole("spinbutton") }).first();
  const owed = await due.locator("td").nth(7).innerText();
  await due.getByRole("spinbutton").fill("9999999");
  await due.getByRole("button", { name: "Receive" }).click();
  await expect(due.getByRole("spinbutton")).toHaveJSProperty("validity.rangeOverflow", true);
  await page.reload();
  await expect(due.locator("td").nth(7)).toHaveText(owed);

  await page.goto("/sales?tab=all&page=2");
  const remove = main(page).getByRole("button", { name: /^Delete sale/ }).first();
  const name = (await remove.getAttribute("aria-label")) ?? "";
  await remove.click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  await remove.click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete Sale" }).click();
  await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  await expect(page).toHaveURL("/sales?tab=all&page=2");
});

test("expenses add up in today's total, and can be edited and deleted", async ({ page }) => {
  await page.goto("/expenses/new");
  await page.getByLabel("Row 1 Expense Name").fill("Tea");
  await page.getByLabel("Row 1 Amount").fill("120");
  await page.getByLabel("Row 1 Amount").press("Enter");
  await expect(page.getByLabel("Row 2 Expense Name")).toBeFocused();
  await page.getByLabel("Row 2 Expense Name").fill("Soap");
  await page.getByLabel("Row 2 Amount").fill("80");
  await page.getByRole("button", { name: "Confirm & Save" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save Expenses" }).dblclick(); // saves once

  await expect(page).toHaveURL("/expenses?tab=today");
  await expect(main(page)).toContainText("Today Total: ৳ 200.00");
  await expect(main(page).locator("tbody tr")).toHaveCount(2);

  await main(page).locator("tr", { hasText: "Tea" }).getByRole("link", { name: /^Edit expense/ }).click();
  await page.getByLabel(/Amount/).fill("150");
  await page.getByRole("button", { name: /Save|Update/ }).click();
  await expect(main(page)).toContainText("Today Total: ৳ 230.00");
  await main(page).locator("tr", { hasText: "Soap" }).getByRole("button", { name: /^Delete expense/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete Expense" }).click();
  await expect(main(page)).toContainText("Today Total: ৳ 150.00");
});

test("a part-paid salary shows what's left, then turns paid", async ({ page }) => {
  await page.goto("/staff/new");
  await page.getByLabel("Staff Name").fill("Night Guard");
  await page.getByLabel(/Monthly Salary/).fill("9000");
  await page.getByLabel("Address").fill("Agrabad");
  await page.getByRole("button", { name: "Add Staff Member" }).click();
  await expect(page).toHaveURL("/staff");

  const openPayment = async () => {
    await page.goto("/salary/pay");
    await page.getByLabel("Staff Member").selectOption({ label: "Night Guard (৳ 9,000.00)" });
  };
  await openPayment();
  await page.getByLabel(/Amount to Pay/).fill("5000");
  await expect(main(page)).toContainText("Advance / Partial");
  await page.getByRole("button", { name: "Record Salary Payment" }).click();
  await expect(page).toHaveURL("/salary");

  await page.goto("/salary/staff");
  await main(page).locator("tr", { hasText: "Night Guard" }).getByRole("link").first().click();
  await expect(main(page)).toContainText("৳ 4,000.00");
  await openPayment();
  await page.getByRole("button", { name: /Fill Remaining \(৳ 4,000.00\)/ }).click();
  await page.getByRole("button", { name: "Record Salary Payment" }).click();
  await expect(page).toHaveURL("/salary");
  await expect(main(page).locator("tbody tr").first()).toContainText("Paid");
});

test("a save the app can't confirm keeps everything typed", async ({ page }) => {
  await page.goto("/expenses/new");
  await page.getByLabel("Row 1 Expense Name").fill("Kept after a failure");
  await page.getByLabel("Row 1 Amount").fill("75");
  const save = async () => {
    await page.getByRole("button", { name: "Confirm & Save" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Save Expenses" }).click();
  };

  await page.route("**/expenses/new", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await save();
  await expect(page.getByRole("status").first()).toContainText("No answer from the app");
  await expect(page.getByLabel("Row 1 Expense Name")).toHaveValue("Kept after a failure");

  await page.unroute("**/expenses/new");
  await save();
  await expect(page).toHaveURL("/expenses?tab=today");
  await expect(main(page).getByText("Kept after a failure")).toHaveCount(1);
});

test("a login that runs out during a memo loses nothing", async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("/login?next=/expenses/new");
  await signIn(page);
  await page.getByLabel("Row 1 Expense Name").fill("Typed before the login ran out");
  await page.getByLabel("Row 1 Amount").fill("60");
  await context.clearCookies();
  await page.getByRole("button", { name: "Confirm & Save" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save Expenses" }).click();
  await expect(page.getByRole("status").first()).toContainText("No answer from the app");

  const secondTab = await context.newPage();
  await secondTab.goto("/login");
  await signIn(secondTab);
  await expect(secondTab).toHaveURL("/");
  await page.getByRole("button", { name: "Confirm & Save" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save Expenses" }).click();
  await expect(page).toHaveURL("/expenses?tab=today");
  await expect(main(page).getByText("Typed before the login ran out")).toHaveCount(1);
});

test("assigns multiple co-staff to a single service row without splitting or doubling the bill", async ({ page }) => {
  await page.goto("/sales/new");
  await page.getByLabel("Row 1 Staff").selectOption("7"); // Sumon Sarkar
  await page.getByLabel("Row 1 Car Name").fill("Toyota Land Cruiser");
  await page.getByLabel("Row 1 Vehicle Color").selectOption("black");
  await page.getByLabel("Row 1 Service").selectOption("7"); // Full Wash (Sedan) ৳500
  await page.getByLabel("Row 1 Payment Status").selectOption("nagad");

  // Add two co-staff to Row 1, then remove the second
  await page.getByLabel("Row 1 Add Co-Staff").selectOption("8"); // Fahim Chowdhury
  await page.getByLabel("Row 1 Add Co-Staff").selectOption("9"); // Sakib Uddin
  await expect(main(page)).toContainText("3 staff assigned to this service");
  await page.getByRole("button", { name: "Remove Sakib Uddin from row 1" }).click();
  await expect(main(page)).toContainText("2 staff assigned to this service");

  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("dialog")).toContainText("1 service row(s)");
  await expect(page.getByRole("dialog")).toContainText("৳ 500.00");
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL("/sales?tab=today");
  const todayRow = main(page).locator("tr", { hasText: "Toyota Land Cruiser" });
  await expect(todayRow).toHaveCount(1);
  await expect(todayRow).toContainText("Sumon Sarkar, Fahim Chowdhury");
  await expect(todayRow).toContainText("৳ 500.00");

  const d = today();
  await page.goto(`/sales?tab=range&start=${d}&end=${d}`);
  await expect(main(page)).toContainText("Sumon Sarkar, Fahim Chowdhury");
});

test("adds multiple services to a single vehicle in 1 click and saves them under one memo", async ({ page }) => {
  await page.goto("/sales/new");
  await page.getByLabel("Row 1 Staff").selectOption("7");
  await page.getByLabel("Row 1 Car Name").fill("Toyota Harrier");
  await page.getByLabel("Row 1 Vehicle Color").selectOption("white");
  await page.getByLabel("Row 1 Service").selectOption("7"); // Full Wash (Sedan) ৳500
  await page.getByLabel("Row 1 Payment Status").selectOption("cash");

  // Add a 2nd and 3rd service directly for the same vehicle without retyping car/color/staff
  await page.getByLabel("Row 1 Add Another Service For This Vehicle").selectOption("11"); // Engine Oil Change ৳300
  await page.getByLabel("Row 2 Add Another Service For This Vehicle").selectOption("13"); // Regular Polish (Sedan) ৳2500

  await expect(page.getByLabel("Row 2 Car Name")).toHaveValue("Toyota Harrier");
  await expect(page.getByLabel("Row 3 Car Name")).toHaveValue("Toyota Harrier");
  await expect(main(page)).toContainText("3 services");
  await expect(main(page)).toContainText("৳ 3,300.00");

  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("dialog")).toContainText("3 service row(s)");
  await expect(page.getByRole("dialog")).toContainText("৳ 3,300.00");
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL("/sales?tab=today");
  await expect(main(page).getByText("Toyota Harrier")).toHaveCount(3);
  await expect(main(page)).toContainText("Engine Oil Change");
  await expect(main(page)).toContainText("Regular Polish (Sedan)");
});
