import { expect, test, type Page } from "@playwright/test";
import { amount, signIn, today } from "./helpers";

const main = (page: Page) => page.locator("main");
const memoRows = (page: Page, memo: string) => main(page).locator("tr", { hasText: memo });
async function pick(page: Page, label: string, optionName: string | RegExp) {
  await page.getByLabel(label).click();
  await page.getByRole("option", { name: optionName }).first().click();
}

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
  const firstMemoText = (await main(page).getByText(/^#\d+$/).first().innerText()).trim();
  const baseMemoNum = Number(firstMemoText.slice(1));
  const memo1 = `#${baseMemoNum}`;
  const memo2 = `#${baseMemoNum + 1}`;
  const memo3 = `#${baseMemoNum + 2}`;
  const { keyboard } = page;
  const tab = async (times = 1) => {
    for (let i = 0; i < times; i++) await keyboard.press("Tab");
  };

  await expect(page.getByLabel("Row 1 Car Name")).toBeFocused();
  await keyboard.type("Toyota Axio");
  await tab();
  await keyboard.type("white");
  await tab();
  await keyboard.type("Metro-Ga 11-0001");
  await tab();
  await keyboard.type("Sumon Sarkar");
  await tab();
  await keyboard.type("01712345678");
  await tab();
  await keyboard.type("Full Wash (Sedan)"); // ৳500
  await tab(2);
  await keyboard.type("50"); // ৳ discount
  await tab(2);
  await keyboard.type("Cash");
  await keyboard.press("Alt+a");
  await expect(page.getByLabel("Row 2 Car Name")).toBeFocused();
  await expect(page.getByLabel("Row 2 Car Name")).toHaveValue("");
  await keyboard.type("Honda Vezel");
  await tab();
  await keyboard.type("black");
  await tab();
  await keyboard.type("Metro-Ga 11-0001");
  await tab();
  await keyboard.type("Sumon Sarkar");
  await tab();
  await keyboard.type("01712345678");
  await tab();
  await keyboard.type("Half Wash (Sedan)"); // ৳350
  await tab(4);
  await keyboard.type("bKash");
  await keyboard.press("Alt+a");
  await expect(page.getByLabel("Row 3 Car Name")).toBeFocused();
  await expect(page.getByLabel("Row 3 Car Name")).toHaveValue("");
  await keyboard.type("Nissan X-Trail");
  await tab();
  await keyboard.type("silver");
  await tab();
  await keyboard.type("Metro-Ga 11-0001");
  await tab();
  await keyboard.type("Sumon Sarkar");
  await tab();
  await keyboard.type("01712345678");
  await tab();
  await keyboard.type("Full Wash (SUV)"); // ৳700, left unpaid
  await expect(page.getByLabel("Row 1 Customer Mobile")).toHaveValue("01712345678");
  await expect(page.getByLabel("Row 1 Amount Paid")).toHaveValue("450.00");
  await keyboard.press("Control+Enter");
  await expect(page.getByRole("dialog")).toContainText("৳ 800.00 and creating ৳ 700.00 in customer dues");
  await keyboard.press("Enter");

  await expect(page).toHaveURL("/sales?tab=today");
  // 1 specific sequential memo number per individual car sale row
  const axioRow = main(page).locator("tr", { hasText: "Toyota Axio" });
  await expect(axioRow).toContainText(memo1);
  await expect(main(page).locator("tr", { hasText: "Honda Vezel" })).toContainText(memo2);
  await expect(main(page).locator("tr", { hasText: "Nissan X-Trail" })).toContainText(memo3);
  await expect(main(page)).toContainText("৳ 800.00");

  // Print a specific sale directly from Sales Ledger — Invoice no. and Memo no. MUST match exactly
  await axioRow.getByRole("button", { name: new RegExp(`^Print invoice for memo ${baseMemoNum} `) }).click();
  const invDialog = page.getByRole("dialog", { name: /Editable Customer Bill/i });
  await expect(invDialog.getByLabel("Bill number")).toHaveText(memo1);
  await expect(invDialog.getByLabel("Memo number")).toHaveText(memo1);
  await expect(invDialog.getByLabel("Vehicle")).toHaveValue("Toyota Axio");
  await expect(invDialog.getByLabel("Item 1 description")).toHaveValue("Full Wash (Sedan)");
  await expect(invDialog).toContainText("Total paid");
  await expect(invDialog).toContainText("৳ 450.00");
  await invDialog.getByRole("button", { name: "Close bill print studio" }).click();
  await expect(invDialog).toBeHidden();

  await page.goto("/sales?tab=all&mobile=01712345678&reg=11-0001");
  await expect(main(page).getByText("Toyota Axio")).toHaveCount(1);
  await expect(main(page).getByText("Honda Vezel")).toHaveCount(1);
  await expect(main(page).getByText("Nissan X-Trail")).toHaveCount(1);

  await page.goto("/dues");
  const due = memoRows(page, memo3);
  await due.getByRole("spinbutton").fill("200");
  await due.getByRole("button", { name: "Receive" }).click();
  await expect(due).toContainText("৳ 500.00");
  await expect(main(page)).toContainText("Installment 1");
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
  await expect(page.getByRole("status").filter({ hasText: "You can sign out" })).toBeVisible();
  await page.getByLabel("Row 1 Car Registration").fill("Metro-Ga 1");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("status").filter({ hasText: "Complete all highlighted" })).toBeVisible();
  await expect(page.getByLabel("Row 1 Car Name")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Row 1 Staff")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("dialog")).toBeHidden();

  await page.getByLabel("Row 1 Car Name").fill("Toyota Noah");
  const colour = page.getByLabel("Row 1 Vehicle Color");
  await colour.click();
  await expect(page.getByRole("option")).toHaveCount(18); // 17 presets + custom
  await page.getByRole("option", { name: "+ Custom..." }).click();
  await colour.fill("Champagne");
  await pick(page, "Row 1 Staff", "Sumon Sarkar");
  await pick(page, "Row 1 Service", /^Full Wash \(Sedan\)/); // ৳500
  await pick(page, "Row 1 Payment Status", "Cash Paid");
  await page.getByLabel("Row 1 Amount Paid").fill("200");
  await page.getByRole("button", { name: "Add Row" }).click();
  await page.getByRole("button", { name: "Add Row" }).click();
  await pick(page, "Row 3 Service", /^Full Wash \(SUV\)/);
  await page.getByRole("button", { name: "Remove row 2" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Entered by mistake" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove Row" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByLabel("Row 2 Service")).toHaveAttribute("data-value", "8"); // the old row 3
  await page.getByRole("button", { name: "Remove row 2" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Customer cancelled" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove Row" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("dialog")).toContainText("1 car row (1 service)");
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
  await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  await remove.click();
  await page.getByRole("dialog").getByLabel(/Why are you removing this/).fill("Duplicate ledger entry");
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
    await pick(page, "Staff Member", /Night Guard/);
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
  await pick(page, "Row 1 Staff", "Sumon Sarkar");
  await page.getByLabel("Row 1 Car Name").fill("Toyota Land Cruiser");
  await pick(page, "Row 1 Vehicle Color", "Black");
  await pick(page, "Row 1 Service", /^Full Wash \(Sedan\)/); // ৳500
  await page.getByLabel("Row 1 Payment Status").click();
  await expect(page.locator('[role="listbox"] img[src="/images/bkash-logo.png"]')).toBeVisible();
  await expect(page.locator('[role="listbox"] img[src="/images/nagad-logo.png"]')).toBeVisible();
  await page.getByRole("option", { name: "Nagad Paid" }).click();

  // Add two co-staff to Row 1, then remove the second
  await pick(page, "Row 1 Add Co-Staff", "Fahim Chowdhury");
  await pick(page, "Row 1 Add Co-Staff", "Sakib Uddin");
  await expect(main(page)).toContainText("3 staff assigned");
  await page.getByRole("button", { name: "Remove Sakib Uddin from row 1" }).click();
  await expect(main(page)).toContainText("2 staff assigned");

  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("dialog")).toContainText("1 car row (1 service)");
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

test("adds multiple services and co-staff to a single car row and keeps Add Row blank", async ({ page }) => {
  await page.goto("/sales/new");
  await pick(page, "Row 1 Staff", "Sumon Sarkar");
  await page.getByLabel("Row 1 Car Name").fill("Toyota Harrier");
  await pick(page, "Row 1 Vehicle Color", /^White$/);
  await pick(page, "Row 1 Service", /^Full Wash \(Sedan\)/); // ৳500
  await pick(page, "Row 1 Payment Status", "Cash Paid");

  // Add co-staff and multiple services directly on the SAME single car row
  await pick(page, "Row 1 Add Co-Staff", "Fahim Chowdhury");
  await pick(page, "Row 1 Add Co-Staff", "Sakib Uddin");
  await pick(page, "Row 1 Add More Services", /^Engine Oil Change/); // ৳300
  await pick(page, "Row 1 Add More Services", /^Regular Polish \(Sedan\)/); // ৳2500

  // Must stay on 1 single car row (NOT creating extra rows!) and auto-sum totals
  await expect(page.getByLabel("Row 2 Car Name")).toHaveCount(0);
  await expect(page.getByLabel("Row 1 Gross Total")).toHaveValue("3300");
  await expect(page.getByLabel("Row 1 Amount Paid")).toHaveValue("3300.00");
  await expect(main(page)).toContainText("1 car · 3 services");

  // Removing a service pill subtracts its charge cleanly; re-adding restores it
  await page.getByRole("button", { name: "Remove Engine Oil Change from row 1" }).click();
  await expect(page.getByLabel("Row 1 Gross Total")).toHaveValue("3000");
  await pick(page, "Row 1 Add More Services", /^Engine Oil Change/);
  await expect(page.getByLabel("Row 1 Gross Total")).toHaveValue("3300");

  // Clicking + Add Row opens a completely fresh blank car row without modifying Row 1
  await page.getByRole("button", { name: "Add Row" }).click();
  await expect(page.getByLabel("Row 2 Car Name")).toHaveValue("");
  await expect(page.getByLabel("Row 2 Vehicle Color")).toHaveAttribute("data-value", "");
  await expect(page.getByLabel("Row 2 Customer Mobile")).toHaveValue("01");
  await expect(page.getByLabel("Row 2 Service")).toHaveAttribute("data-value", "");
  await page.getByLabel("Row 2 Car Name").fill("Honda Civic");
  await expect(page.getByLabel("Row 1 Car Name")).toHaveValue("Toyota Harrier");
  await page.getByRole("button", { name: "Remove row 2" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Entered by mistake" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove Row" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("dialog")).toContainText("1 car row (3 services)");
  await expect(page.getByRole("dialog")).toContainText("৳ 3,300.00");
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL("/sales?tab=today");
  const todayRow = main(page).locator("tr", { hasText: "Toyota Harrier" });
  await expect(todayRow).toHaveCount(1);
  await expect(todayRow).toContainText("Full Wash (Sedan), Regular Polish (Sedan), Engine Oil Change");
  await expect(todayRow).toContainText("Sumon Sarkar, Fahim Chowdhury, Sakib Uddin");
  await expect(todayRow).toContainText("৳ 3,300.00");

  // All 3 services receive proportional revenue credit in Sales By Service
  const d = today();
  await page.goto(`/sales?tab=by-service&start=${d}&end=${d}`);
  await expect(main(page)).toContainText("Full Wash (Sedan)");
  await expect(main(page)).toContainText("Regular Polish (Sedan)");
  await expect(main(page)).toContainText("Engine Oil Change");
});

test("counts paid rows live on Dashboard and Sales Ledger before Confirm & Save, updates on edit/unpaid, persists across visits, and finalizes without double-counting", async ({ page }) => {
  await page.goto("/sales/new");

  // Row 1: Toyota Premio marked bKash Paid -> must count live immediately without clicking Confirm & Save
  await pick(page, "Row 1 Staff", "Sumon Sarkar");
  await page.getByLabel("Row 1 Car Name").fill("Toyota Premio Live");
  await pick(page, "Row 1 Vehicle Color", /^White$/);
  await pick(page, "Row 1 Service", /^Full Wash \(Sedan\)/); // ৳500
  await pick(page, "Row 1 Payment Status", "bKash Paid");
  await expect(main(page).getByText("Counted", { exact: true })).toHaveCount(1);

  // Row 2: Honda Fit left Unpaid for end-of-day closing
  await page.getByRole("button", { name: "Add Row" }).click();
  await pick(page, "Row 2 Staff", "Fahim Chowdhury");
  await page.getByLabel("Row 2 Customer Mobile").fill("01819283746");
  await page.getByLabel("Row 2 Car Name").fill("Honda Fit Closing");
  await pick(page, "Row 2 Vehicle Color", "Black");
  await pick(page, "Row 2 Service", /^Engine Oil Change/); // ৳300

  // Leave /sales/new WITHOUT clicking Confirm & Save -> Row 1 must ALREADY appear on Today's Sales Ledger
  page.once("dialog", (d) => d.accept());
  await page.getByRole("link", { name: "Today's Sales" }).click();
  await expect(page).toHaveURL("/sales?tab=today");
  await expect(main(page).locator("tr", { hasText: "Toyota Premio Live" })).toHaveCount(1);
  await expect(main(page).locator("tr", { hasText: "Toyota Premio Live" })).toContainText("৳ 500.00");
  await expect(main(page).locator("tr", { hasText: "Honda Fit Closing" })).toHaveCount(0);

  // Dashboard also reflects the live bKash sale immediately
  await page.goto("/");
  await expect(main(page)).toContainText("bKash:");

  // Return to /sales/new -> entire daily sheet (counted Row 1 + unpaid Row 2) is restored
  await page.goto("/sales/new");
  await expect(page.getByLabel("Row 1 Car Name")).toHaveValue("Toyota Premio Live");
  await expect(page.getByLabel("Row 2 Car Name")).toHaveValue("Honda Fit Closing");
  await expect(main(page).getByText("Counted", { exact: true })).toHaveCount(1);

  // Edit Row 1 mid-day: switch back to Unpaid (un-counts), then add 2nd service & switch to Nagad Paid
  await pick(page, "Row 1 Payment Status", "Unpaid");
  await expect(main(page).getByText("Counted", { exact: true })).toHaveCount(0);

  await pick(page, "Row 1 Add More Services", /^Regular Polish \(Sedan\)/); // ৳2500 -> total ৳3000
  await pick(page, "Row 1 Payment Status", "Nagad Paid");
  await expect(main(page).getByText("Counted", { exact: true })).toHaveCount(1);
  await expect(main(page)).toContainText("Nagad:");

  // End-of-day Confirm & Save finalizes remaining Unpaid row without double-counting Row 1
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("dialog")).toContainText("2 car rows (3 services) — 1 already counted live —");
  await expect(page.getByRole("dialog")).toContainText("৳ 3,000.00 and creating ৳ 300.00 in customer dues");
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL("/sales?tab=today");
  const liveRow = main(page).locator("tr", { hasText: "Toyota Premio Live" });
  await expect(liveRow).toHaveCount(1);
  await expect(liveRow).toContainText("Full Wash (Sedan), Regular Polish (Sedan)");
  await expect(liveRow).toContainText("৳ 3,000.00");
  await expect(main(page).locator("tr", { hasText: "Honda Fit Closing" })).toHaveCount(1);

  await page.goto("/dues");
  const dueRow = main(page).locator("tr", { hasText: "Honda Fit Closing" });
  await expect(dueRow).toHaveCount(1);
  await expect(dueRow).toContainText("৳ 300.00");
});

test("enforces Due Reference (4 authorized names) + bill photo upload to unlock Confirm & Save, groups under Counter Dues, and showcases collected Cash on New Sale Memo", async ({ page }) => {
  await page.goto("/sales/new");

  // Fill a vehicle row and switch Status to Due
  await pick(page, "Row 1 Staff", "Sumon Sarkar");
  await page.getByLabel("Row 1 Customer Mobile").fill("01755667788");
  await page.getByLabel("Row 1 Car Name").fill("BMW X5 RefDue");
  await pick(page, "Row 1 Vehicle Color", "Black");
  await page.getByLabel("Row 1 Car Registration").fill("Metro-Gha 14-8899");
  await pick(page, "Row 1 Service", /^Regular Polish \(Sedan\)/); // ৳2500
  await pick(page, "Row 1 Payment Status", /^Due$/);

  // Confirm & Save MUST be locked while Reference or Due bill photo is missing (even via Ctrl+Enter)
  await expect(main(page).getByRole("button", { name: "Confirm & Save" })).toBeDisabled();
  await expect(main(page)).toContainText("Closing locked:");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("dialog")).toBeHidden();

  // Photo-only (without Reference) MUST stay locked
  await page.getByLabel("Row 1 Due Bill Photo").setInputFiles("public/images/bkash-logo.png");
  await expect(main(page).getByRole("button", { name: "View Bill" })).toBeVisible();
  await expect(main(page).getByRole("button", { name: "Confirm & Save" })).toBeDisabled();

  // Remove photo and pick Reference -> Reference-only (without photo) MUST stay locked
  await page.getByRole("button", { name: "Remove due bill photo from row 1" }).click();
  await page.getByLabel("Row 1 Due Reference").click();
  await expect(page.getByRole("option")).toHaveCount(4);
  for (const refName of ["Rafsun", "Hamid", "Ikti", "Karim"]) {
    await expect(page.getByRole("option", { name: refName, exact: true })).toBeVisible();
  }
  await page.getByRole("option", { name: "Rafsun", exact: true }).click();
  await expect(main(page).getByRole("button", { name: "Confirm & Save" })).toBeDisabled();

  // Upload a real colorful bill photo -> now BOTH Reference & Photo are present, unlocking Confirm & Save
  await page.getByLabel("Row 1 Due Bill Photo").setInputFiles("public/images/bkash-logo.png");
  await expect(main(page).getByRole("button", { name: "View Bill" })).toBeVisible();
  await expect(main(page).getByRole("button", { name: "Confirm & Save" })).toBeEnabled();

  await page.getByRole("button", { name: "Confirm & Save" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm & Save Memo" }).click();
  await expect(page).toHaveURL("/sales?tab=today");

  // Open Counter -> Dues via sidebar, filter by Rafsun, inspect uploaded bill, and add to Cash
  await page.getByRole("link", { name: "Dues", exact: true }).click();
  await expect(page).toHaveURL("/dues");
  await main(page).getByRole("link", { name: /Rafsun.*Authorized Reference/ }).click();
  await expect(page).toHaveURL("/dues?ref=Rafsun");

  const refDueRow = main(page).locator("tr", { hasText: "BMW X5 RefDue" });
  await expect(refDueRow).toHaveCount(1);
  await expect(refDueRow).toContainText("Ref: Rafsun");
  await expect(refDueRow).toContainText("৳ 2,500.00");

  // View uploaded bill photo in modal -> image must decode visibly (not black) and support Replace Photo
  await refDueRow.getByRole("button", { name: "View Due Bill" }).click();
  const billDialog = page.getByRole("dialog");
  await expect(billDialog).toContainText("Authorized Reference: Rafsun");
  const billImg = billDialog.locator("img");
  await expect(billImg).toBeVisible();
  await expect(billImg).toHaveJSProperty("complete", true);
  const brightness = await billImg.evaluate((el: HTMLImageElement) => {
    const c = document.createElement("canvas");
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(el, 0, 0, 16, 16);
    const d = ctx.getImageData(0, 0, 16, 16).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += (d[i]! + d[i + 1]! + d[i + 2]!) / 3;
    return { w: el.naturalWidth, h: el.naturalHeight, avg: sum / (d.length / 4) };
  });
  expect(brightness.w).toBeGreaterThan(0);
  expect(brightness.avg).toBeGreaterThan(50);

  // Replace bill photo directly from modal
  await page.getByLabel("Replace due bill photo").setInputFiles("public/images/nagad-logo.png");
  await expect(page.getByRole("status").filter({ hasText: "Updated due bill" })).toBeVisible();
  await page.getByRole("button", { name: "Close due bill viewer" }).click();

  // Add full due bill to Cash
  await refDueRow.getByRole("button", { name: "Full" }).click();
  await refDueRow.getByRole("button", { name: "Receive" }).click();
  await expect(refDueRow).toHaveCount(0);

  // Visit New Sale Memo -> collected due MUST showcase in Dues Added to Cash Register Today & Day Register Total
  await page.goto("/sales/new");
  await expect(main(page)).toContainText("Dues Added to Cash Register Today");
  await expect(main(page)).toContainText("BMW X5 RefDue");
  await expect(main(page)).toContainText("Ref: Rafsun");
  await expect(main(page)).toContainText("+৳ 2,500.00");
  await expect(main(page)).toContainText("Day Register Total");

  // The Sales Ledger lists it beside the sales, today and in a date range
  for (const tab of ["today", `range&start=${today()}&end=${today()}`]) {
    await page.goto(`/sales?tab=${tab}`);
    const dues = main(page).locator("section", { hasText: "Dues Collected" });
    await expect(dues.locator("tr", { hasText: "BMW X5 RefDue" })).toContainText("+৳ 2,500.00");
    await expect(main(page)).toContainText("Total Received:");
  }

  // The Dashboard's recent list shows the money too
  await page.goto("/");
  const collected = main(page).locator("tr", { hasText: "BMW X5 RefDue" }).filter({ hasText: "Due collected · Fully paid" });
  await expect(collected).toContainText("+৳ 2,500.00");
});

test("blocks logout until Confirm & Save closes today's counter sheet", async ({ browser }) => {
  test.slow(); // a long journey with its own sign-in; it ran out of time on a busy PC
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  try {
    await page.goto("/login?next=/sales/new");
    await signIn(page);
    await expect(page).toHaveURL("/sales/new");

    // Row 1: Cash Paid (live-counted)
    await pick(page, "Row 1 Staff", "Sumon Sarkar");
    await page.getByLabel("Row 1 Car Name").fill("Suzuki Swift Lock");
    await pick(page, "Row 1 Vehicle Color", "White");
    await pick(page, "Row 1 Service", /^Full Wash \(Sedan\)/); // ৳500
    await pick(page, "Row 1 Payment Status", /^Cash Paid$/);
    await expect(main(page)).toContainText("1 row already live on Dashboard & Ledger", { timeout: 15_000 }); // saved live, over the network

    // Row 2: Due (incomplete — locks Confirm & Save)
    await page.getByRole("button", { name: "Add Row" }).click();
    await pick(page, "Row 2 Staff", "Sumon Sarkar");
    await page.getByLabel("Row 2 Car Name").fill("Toyota Vitz Lock");
    await pick(page, "Row 2 Vehicle Color", "Black");
    await pick(page, "Row 2 Service", /^Full Wash \(Sedan\)/); // ৳500
    await pick(page, "Row 2 Payment Status", /^Due$/);
    await expect(main(page).getByRole("button", { name: "Confirm & Save" })).toBeDisabled();

    // 1. Clicking Out on /sales/new MUST be blocked
    await page.getByRole("button", { name: "Out" }).click();
    await expect(page.getByRole("dialog")).toContainText("Confirm & Save Required Before Sign Out");
    await expect(page.getByRole("dialog")).toContainText("missing an authorized Reference");
    await page.getByRole("dialog").getByRole("button", { name: "Back to Counter Sheet" }).click();
    await expect(page).toHaveURL("/sales/new");

    // 2. Navigating away to Dashboard MUST STILL block logout and link back to New Sale Memo
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("link", { name: "Dashboard", exact: true }).click();
    await expect(page).toHaveURL("/");

    await page.getByRole("button", { name: "Out" }).click();
    await expect(page.getByRole("dialog")).toContainText("Confirm & Save Required Before Sign Out");
    await page.getByRole("dialog").getByRole("button", { name: "Go to New Sale Memo" }).click();
    await expect(page).toHaveURL("/sales/new");

    // 3. Complete Due Reference + bill photo, then click Confirm & Save -> unlocks logout
    await pick(page, "Row 2 Due Reference", /^Karim$/);
    const png1x1 = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
      "base64"
    );
    await page.getByLabel("Row 2 Due Bill Photo").setInputFiles({
      name: "karim-due-bill.png",
      mimeType: "image/png",
      buffer: png1x1,
    });
    await expect(main(page).getByRole("button", { name: "Confirm & Save" })).toBeEnabled();

    await page.getByRole("button", { name: "Confirm & Save" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm & Save Memo" }).click();
    await expect(page).toHaveURL("/sales?tab=today");

    // 4. Logout now works cleanly
    await page.getByRole("button", { name: "Out" }).click();
    await expect(page).toHaveURL(/\/login/);
  } finally {
    await context.close();
  }
});

test("ten cars and an empty last row: Confirm & Save closes the day and signing out works", async ({ browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("/login?next=/sales/new");
  await signIn(page);
  for (let row = 1; row <= 10; row++) {
    await page.getByLabel(`Row ${row} Car Name`).fill(`Closing Car ${row}`);
    await pick(page, `Row ${row} Vehicle Color`, "Black");
    await pick(page, `Row ${row} Staff`, "Sumon Sarkar");
    await pick(page, `Row ${row} Service`, /^Full Wash \(Sedan\)/); // ৳500
    if (row % 2) await pick(page, `Row ${row} Payment Status`, "Cash Paid"); // the others stay unpaid: customer dues
    await page.getByRole("button", { name: "Add Row" }).click();
  }
  await expect(page.getByLabel("Row 11 Car Name")).toHaveValue("");
  await page.getByRole("button", { name: "Out" }).click(); // not closed yet
  await expect(page.getByRole("dialog")).toContainText("10 unconfirmed rows");
  await page.getByRole("dialog").getByRole("button", { name: "Back to Counter Sheet" }).click();

  await page.getByRole("button", { name: "Confirm & Save" }).click();
  await expect(page.getByRole("dialog")).toContainText("10 car rows (10 services)");
  await expect(page.getByRole("dialog")).toContainText("৳ 2,500.00 and creating ৳ 2,500.00 in customer dues");
  await page.getByRole("dialog").getByRole("button", { name: "Confirm & Save Memo" }).click();
  await expect(page).toHaveURL("/sales?tab=today");
  await expect(main(page).locator("tr", { hasText: "Closing Car" })).toHaveCount(10);

  await page.goto("/sales/new"); // an empty sheet, even with several rows, doesn't block it either
  await page.getByRole("button", { name: "Add Row" }).click();
  await page.getByRole("button", { name: "Out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await context.close();
});

async function fillCar(page: Page, name: string) {
  await page.goto("/sales/new");
  await page.getByLabel("Row 1 Car Name").fill(name);
  await pick(page, "Row 1 Vehicle Color", "Black");
  await pick(page, "Row 1 Staff", "Sumon Sarkar");
  await pick(page, "Row 1 Service", /^Full Wash \(Sedan\)/); // ৳500
}

async function removeCar(page: Page) {
  await page.getByRole("button", { name: "Remove row 1" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/Why are you removing this/).fill("Test car");
  await dialog.getByRole("button", { name: "Remove Row" }).click();
  await expect(dialog).toBeHidden();
}

test("a part payment stays when a service is added to the car", async ({ page }) => {
  await fillCar(page, "Part Paid Car");
  await page.getByLabel("Row 1 Amount Paid").fill("200");
  await pick(page, "Row 1 Add More Services", /^Half Wash \(Sedan\)/); // ৳350
  await expect(page.getByLabel("Row 1 Gross Total")).toHaveValue("850");
  await expect(page.getByLabel("Row 1 Amount Paid")).toHaveValue("200");
  await removeCar(page);
});

test("a paid car without a color says what is missing, and is counted once it has one", async ({ page }) => {
  await page.goto("/sales/new");
  await page.getByLabel("Row 1 Car Name").fill("Colorless Car");
  await pick(page, "Row 1 Service", /^Full Wash \(Sedan\)/); // ৳500
  await pick(page, "Row 1 Payment Status", "bKash Paid");
  await expect(main(page).getByText("Not counted: add color, staff")).toBeVisible();
  await expect(main(page)).toContainText("1 paid car (৳ 500.00) not on Dashboard yet");
  // The note doesn't push the row's buttons off the sheet
  const sheet = (await main(page).locator("table").first().locator("..").boundingBox())!;
  const remove = (await page.getByRole("button", { name: "Remove row 1" }).boundingBox())!;
  expect(remove.x + remove.width).toBeLessThanOrEqual(sheet.x + sheet.width);
  await pick(page, "Row 1 Vehicle Color", "Black");
  await expect(main(page).getByText("Not counted: add staff")).toBeVisible();
  await pick(page, "Row 1 Staff", "Sumon Sarkar");
  await expect(main(page).getByText("Counted", { exact: true })).toBeVisible();
  await expect(main(page)).not.toContainText("not on Dashboard yet");
  await removeCar(page);
});

test("a paid car the server didn't take says so, and is counted when the page is opened again", async ({ page }) => {
  await page.route("**/api/sales/live", (route) => route.abort());
  await fillCar(page, "Offline Car");
  await pick(page, "Row 1 Payment Status", "Cash Paid");
  await expect(main(page).getByText("Not saved yet, retrying")).toBeVisible();
  await expect(main(page).getByText("Not counted")).toBeHidden(); // nothing is missing on the row

  await page.unroute("**/api/sales/live");
  await page.goto("/sales");
  await page.goto("/sales/new");
  await expect(main(page).getByText("Counted", { exact: true })).toBeVisible();

  await page.route("**/api/sales/live", (route) => route.abort());
  await page.getByLabel("Row 1 Gross Total").fill("600");
  await expect(main(page).getByText("Not saved yet, retrying")).toBeVisible(); // not "Counted": the sale still says 500
  await page.unroute("**/api/sales/live");
  await expect(main(page).getByText("Counted", { exact: true })).toBeVisible({ timeout: 15_000 });
  await removeCar(page);
});

test("requires a removal reason popup on Remove and displays reason, date/time, and car info under Reports -> Removed Data", async ({ page }) => {
  await page.goto("/sales/new");
  const memoBeforeRemove = (await main(page).getByText(/^#\d+$/).first().innerText()).trim();

  // Fill a live-counted paid vehicle on Row 1
  await pick(page, "Row 1 Staff", "Sumon Sarkar");
  await page.getByLabel("Row 1 Customer Mobile").fill("01788990011");
  await page.getByLabel("Row 1 Car Name").fill("Nissan X-Trail Audit");
  await pick(page, "Row 1 Vehicle Color", "Silver");
  await page.getByLabel("Row 1 Car Registration").fill("Metro-Gha 22-4455");
  await pick(page, "Row 1 Service", /^Regular Polish \(Sedan\)/); // ৳2500
  await pick(page, "Row 1 Payment Status", /^Cash Paid$/);
  await expect(main(page)).toContainText("1 row already live on Dashboard & Ledger");

  // Click Remove -> reason popup opens and refuses empty submission
  await page.getByRole("button", { name: "Remove row 1" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).toContainText("Nissan X-Trail Audit");
  await dlg.getByRole("button", { name: "Remove Row" }).click();
  await expect(dlg.getByRole("alert")).toContainText("explain why");

  // Enter reason and confirm -> row resets to blank, un-counts live sale, and releases the memo number
  await dlg.getByLabel(/Why are you removing this/).fill("Customer postponed polish to tomorrow");
  await dlg.getByRole("button", { name: "Remove Row" }).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByLabel("Row 1 Car Name")).toHaveValue("");
  await expect(main(page).getByText(/^#\d+$/).first()).toHaveText(memoBeforeRemove);

  // Open Reports -> Removed Data via sidebar and verify full audit row does NOT count the memo
  await page.getByRole("link", { name: "Removed Data", exact: true }).click();
  await expect(page).toHaveURL("/reports/removed");

  const auditRow = main(page).locator("tr", { hasText: "Nissan X-Trail Audit" });
  await expect(auditRow).toHaveCount(1);
  await expect(auditRow).toContainText(/silver/i);
  await expect(auditRow).toContainText("Metro-Gha 22-4455");
  await expect(auditRow).toContainText("01788990011");
  await expect(auditRow).toContainText("Regular Polish (Sedan)");
  await expect(auditRow).toContainText("Customer postponed polish to tomorrow");
  await expect(auditRow).toContainText("Counter Row");
  await expect(auditRow).toContainText("Memo not counted");
  await expect(auditRow).not.toContainText(`Memo ${memoBeforeRemove}`);
  await expect(auditRow).toContainText(/AM|PM/);
});

test("supports Accounts Pay with Rafsun, Ikti, Karim, Hamid recipient selection and shows holder across ledger and dashboard", async ({ page }) => {
  await page.goto("/sales/new");

  await pick(page, "Row 1 Staff", "Sumon Sarkar");
  await page.getByLabel("Row 1 Customer Mobile").fill("01766554433");
  await page.getByLabel("Row 1 Car Name").fill("Toyota Axio AccPay");
  await pick(page, "Row 1 Vehicle Color", "Black");
  await page.getByLabel("Row 1 Car Registration").fill("Metro-Ga 77-8899");
  await pick(page, "Row 1 Service", /^Full Wash \(SUV\)/); // ৳700

  // Select Accounts Pay -> Confirm & Save stays locked until one of the 4 holders is picked
  await pick(page, "Row 1 Payment Status", /^Accounts Pay$/);
  const recipientGroup = page.getByRole("group", { name: "Row 1 Accounts Pay recipient" });
  for (const name of ["Rafsun", "Ikti", "Karim", "Hamid"]) {
    await expect(recipientGroup.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Confirm & Save" })).toBeDisabled();

  // Select Ikti -> unlocks Confirm & Save and counts live immediately
  await recipientGroup.getByRole("button", { name: "Ikti", exact: true }).click();
  await expect(main(page)).toContainText("Received into Ikti's account");
  await expect(main(page)).toContainText("1 row already live on Dashboard & Ledger");
  await expect(page.getByRole("button", { name: "Confirm & Save" })).toBeEnabled();

  // Finalize memo
  await page.getByRole("button", { name: "Confirm & Save" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm & Save Memo" }).click();
  await expect(page).toHaveURL(/\/sales\?tab=today/);

  // Sales Ledger clearly shows whose account received payment
  const ledgerRow = main(page).locator("tr", { hasText: "Toyota Axio AccPay" });
  await expect(ledgerRow).toContainText("Accounts · Ikti");

  // Dashboard Settlement Mix & Recent Sale Memos both show Accounts holder name (Ikti)
  await page.goto("/");
  await expect(main(page)).toContainText("Accounts:");
  await expect(main(page)).toContainText(/Ikti:\s*৳\s*700\.00/);
  const recentMemoRow = main(page).locator("tr", { hasText: "Toyota Axio AccPay" });
  await expect(recentMemoRow).toContainText("Accounts · Ikti");
});

test("auto-saves expenses live when clicking Add Row, persists across visits, and finalizes on Confirm & Save without double-counting", async ({ page }) => {
  await page.goto("/expenses/new");

  // Enter Row 1 and click Add Row -> immediately saved live while sheet stays open
  await page.getByLabel("Row 1 Expense Name").fill("Live Workshop Electricity");
  await page.getByLabel("Row 1 Amount").fill("350");
  await page.getByRole("button", { name: "Add Row" }).click();
  await expect(main(page)).toContainText("1 row already live on Dashboard & Expenses");

  // Click Today's Expenses link directly (must NOT pop up a false unsaved warning) BEFORE Confirm & Save
  await main(page).getByRole("link", { name: "Today's Expenses" }).click();
  await expect(page).toHaveURL("/expenses?tab=today");
  await expect(main(page).locator("tr", { hasText: "Live Workshop Electricity" })).toContainText("৳ 350.00");

  // Also confirm Dashboard already reflects today's live expense
  await page.goto("/");
  await expect(main(page)).toContainText("Today Expenses");

  // Return to Add Shop Expenses -> open daily sheet is still restored
  await page.goto("/expenses/new");
  await expect(page.getByLabel("Row 1 Expense Name")).toHaveValue("Live Workshop Electricity");
  await expect(main(page)).toContainText("1 row already live on Dashboard & Expenses");

  // Enter Row 2, click Add Row (leaving a blank Row 3), then click Confirm & Save at closing
  await page.getByLabel("Row 2 Expense Name").fill("Live Microfiber Cloth");
  await page.getByLabel("Row 2 Amount").fill("250");
  await page.getByRole("button", { name: "Add Row" }).click();
  await expect(main(page)).toContainText("2 rows already live on Dashboard & Expenses");

  await page.getByRole("button", { name: "Confirm & Save" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save Expenses" }).click();
  await expect(page).toHaveURL("/expenses?tab=today");

  // Confirm zero double-counting: exactly 1 row for each expense
  await expect(main(page).locator("tr", { hasText: "Live Workshop Electricity" })).toHaveCount(1);
  await expect(main(page).locator("tr", { hasText: "Live Microfiber Cloth" })).toHaveCount(1);
});

test("search opens the one memo, and a due paid later shows on the ledger, the invoice and the delete warning", async ({ page }) => {
  await page.goto("/sales/new");
  await page.getByLabel("Row 1 Car Name").fill("Paid Later Car");
  await pick(page, "Row 1 Vehicle Color", /^White$/);
  await pick(page, "Row 1 Staff", "Sumon Sarkar");
  await pick(page, "Row 1 Service", /Full Wash \(Sedan\)/);
  const memo = (await main(page).getByText(/^#\d+$/).first().innerText()).trim().slice(1);
  await page.getByRole("button", { name: "Confirm & Save" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm & Save Memo" }).click();
  await expect(page).toHaveURL(/\/sales\?tab=today/);

  await page.goto("/dues");
  const due = main(page).locator("tr", { hasText: "Paid Later Car" });
  await due.getByRole("button", { name: "Full" }).click();
  await due.getByRole("button", { name: "Receive" }).click();
  await expect(main(page).locator("tr", { hasText: "Paid Later Car" }).getByRole("button", { name: "Receive" })).toHaveCount(0);

  await page.goto("/sales?tab=all");
  await page.keyboard.press("Control+k");
  await page.keyboard.type(memo);
  await page.getByRole("button", { name: new RegExp(`Memo #${memo}`) }).click();
  await expect(page).toHaveURL(`/sales?tab=all&memo=${memo}`);
  await expect(main(page).locator("tbody tr")).toHaveCount(1);
  const ledgerRow = memoRows(page, `#${memo}`);
  await expect(ledgerRow).toContainText("Paid Later Car");
  await expect(ledgerRow).toContainText("Due Paid");
  await ledgerRow.getByRole("button", { name: /^Print invoice/ }).click();
  await expect(page.locator("article")).toContainText("Due paid later");
  await expect(page.locator("article")).toContainText("Total paid");
  await page.keyboard.press("Escape");
  await ledgerRow.getByRole("button", { name: /^Delete sale/ }).click();
  await expect(page.getByRole("dialog")).toContainText("due was already collected");
});

test("a counter sheet that isn't dated today says so, and can be moved to today while nothing on it is counted", async ({ page, request }) => {
  const day = today();
  const key = `${Date.now()}-e2eolddate`;
  const save = await request.post("/api/sheets/expenses", {
    data: { date: "2026-01-05", setDate: true, rows: [{ key, rev: null, data: { costName: "Left overnight", costAmount: "" } }], removed: [] },
  });
  expect(save.ok()).toBe(true);
  await page.goto("/expenses/new");
  await expect(main(page)).toContainText("This sheet is dated 05 Jan 2026, but today is");
  await page.getByRole("button", { name: "Change to today" }).click();
  await expect(main(page)).not.toContainText("This sheet is dated");
  await expect(page.getByLabel("Expense Date")).toHaveValue(day);
});

test("Month-to-Month can go back a year", async ({ page }) => {
  await page.goto("/reports/month-to-month");
  const year = Number(today().slice(0, 4));
  await page.getByRole("navigation", { name: "Year" }).getByRole("link", { name: String(year - 1) }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(String(year - 1));
});

test("dynamically adds and edits services from More services dropdown and extra service pills", async ({ page }) => {
  await page.goto("/sales/new");

  // Row 1: primary Full Wash (Sedan) (৳500)
  await pick(page, "Row 1 Staff", "Sumon Sarkar");
  await page.getByLabel("Row 1 Car Name").fill("Mazda CX-5 DynamicSvc");
  await pick(page, "Row 1 Vehicle Color", "Black");
  await pick(page, "Row 1 Service", /^Full Wash \(Sedan\)/); // ৳500
  await pick(page, "Row 1 Payment Status", "Cash Paid");
  await expect(main(page).getByText("Counted", { exact: true })).toHaveCount(1);

  // Dynamically add a brand-new service from + More services (using search box prefill)
  await page.getByLabel("Row 1 Add More Services").click();
  await page.getByLabel("Search services...").fill("Headlight Restoration");
  await page.getByRole("button", { name: /Add new service "Headlight Restoration"/ }).click();
  const addDialog = page.getByRole("dialog", { name: "Add New Service" });
  await expect(addDialog.getByLabel(/Service Name/)).toHaveValue("Headlight Restoration");
  await addDialog.getByLabel(/Price/).fill("800");
  await addDialog.getByRole("button", { name: "Add Service" }).click();
  await expect(addDialog).toBeHidden();

  await expect(main(page)).toContainText("Headlight Restoration (৳ 800.00)");
  await expect(page.getByLabel("Row 1 Gross Total")).toHaveValue("1300");
  await expect(page.getByLabel("Row 1 Amount Paid")).toHaveValue("1300.00");

  // Dynamically edit the already-added extra service directly from its pill
  await page.getByRole("button", { name: "Edit Headlight Restoration on row 1" }).click();
  const editPillDialog = page.getByRole("dialog", { name: "Edit Service" });
  await editPillDialog.getByLabel(/Service Name/).fill("Headlight Polish");
  await editPillDialog.getByLabel(/Price/).fill("950");
  await editPillDialog.getByRole("button", { name: "Save Service" }).click();
  await expect(editPillDialog).toBeHidden();

  await expect(main(page)).toContainText("Headlight Polish (৳ 950.00)");
  await expect(page.getByLabel("Row 1 Gross Total")).toHaveValue("1450");
  await expect(page.getByLabel("Row 1 Amount Paid")).toHaveValue("1450.00");

  // Row 2: dynamically edit a service right inside the + More services dropdown
  await page.getByRole("button", { name: "Add Row" }).click();
  await pick(page, "Row 2 Staff", "Fahim Chowdhury");
  await page.getByLabel("Row 2 Car Name").fill("Toyota CH-R DynamicSvc");
  await pick(page, "Row 2 Vehicle Color", /^White$/);
  await pick(page, "Row 2 Service", /^Full Wash \(Sedan\)/); // ৳500
  await page.getByLabel("Row 2 Add More Services").click();
  await page.getByRole("button", { name: "Edit Headlight Polish", exact: true }).click();
  const editMenuDialog = page.getByRole("dialog", { name: "Edit Service" });
  await editMenuDialog.getByLabel(/Price/).fill("1100");
  await editMenuDialog.getByRole("button", { name: "Save Service" }).click();
  await expect(editMenuDialog).toBeHidden();

  // Row 1 keeps its already-agreed ৳950 price; selecting Headlight Polish on Row 2 uses the new ৳1,100 price
  await expect(page.getByLabel("Row 1 Gross Total")).toHaveValue("1450");
  await expect(main(page)).toContainText("Headlight Polish (৳ 950.00)");
  await pick(page, "Row 2 Add More Services", /^Headlight Polish/);
  await expect(main(page)).toContainText("Headlight Polish (৳ 1,100.00)");
  await expect(page.getByLabel("Row 2 Gross Total")).toHaveValue("1600");
  await pick(page, "Row 2 Payment Status", "Cash Paid");
  await expect(page.getByLabel("Row 2 Amount Paid")).toHaveValue("1600.00");

  // Save both rows and confirm updated service name + totals appear on Sales Ledger
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("dialog")).toContainText("2 car rows (4 services)");
  await expect(page.getByRole("dialog")).toContainText("৳ 3,050.00");
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL("/sales?tab=today");
  const row1 = main(page).locator("tr", { hasText: "Mazda CX-5 DynamicSvc" });
  const row2 = main(page).locator("tr", { hasText: "Toyota CH-R DynamicSvc" });
  await expect(row1).toContainText("Full Wash (Sedan), Headlight Polish");
  await expect(row1).toContainText("৳ 1,450.00");
  await expect(row2).toContainText("Full Wash (Sedan), Headlight Polish");
  await expect(row2).toContainText("৳ 1,600.00");
});

test("supports discounts on Counter Dues (discount-only and Full after discount) and reconciles cash drawer and invoice", async ({ page }) => {
  await page.goto("/sales/new");

  // Create a ৳ 2,500 Due bill under Karim
  await pick(page, "Row 1 Staff", "Sumon Sarkar");
  await page.getByLabel("Row 1 Customer Mobile").fill("01722334455");
  await page.getByLabel("Row 1 Car Name").fill("Toyota Premio DueDisc");
  await pick(page, "Row 1 Vehicle Color", "Black");
  await pick(page, "Row 1 Service", /^Regular Polish \(Sedan\)/); // ৳2500
  await pick(page, "Row 1 Payment Status", /^Due$/);
  await pick(page, "Row 1 Due Reference", /^Karim$/);
  await page.getByLabel("Row 1 Due Bill Photo").setInputFiles("public/images/bkash-logo.png");
  await page.getByRole("button", { name: "Confirm & Save" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm & Save Memo" }).click();
  await expect(page).toHaveURL("/sales?tab=today");

  // Open Counter Dues -> apply a ৳ 200 discount-only adjustment first
  await page.goto("/dues");
  const dueRow = main(page).locator("tr", { hasText: "Toyota Premio DueDisc" });
  await expect(dueRow).toContainText("৳ 2,500.00");
  await dueRow.getByLabel(/^Disc ৳/).fill("200");
  await expect(dueRow).toContainText("Net: ৳ 2,300.00");
  await dueRow.getByRole("button", { name: "Apply" }).click();
  await expect(dueRow).toContainText("৳ 2,300.00");
  await expect(dueRow).toContainText("Disc −৳ 200.00");

  // Now type ৳ 300 discount + click Full -> payment auto-fills 2000.00 ("Full settle"), then Receive
  await dueRow.getByLabel(/^Disc ৳/).fill("300");
  await dueRow.getByRole("button", { name: "Full" }).click();
  await expect(dueRow.getByRole("spinbutton")).toHaveValue("2000.00");
  await expect(dueRow).toContainText("Full settle");
  await dueRow.getByRole("button", { name: "Receive" }).click();
  await expect(dueRow).toHaveCount(0);

  // Appears under Fully Paid with both discount & cash installment recorded
  await main(page).getByRole("link", { name: "Fully Paid" }).click();
  const settledRow = main(page).locator("tr", { hasText: "Toyota Premio DueDisc" });
  await expect(settledRow).toContainText("৳ 2,000.00");
  await expect(settledRow).toContainText("Disc −৳ 500.00");
  await expect(main(page)).toContainText("Disc −৳ 200.00");
  await expect(main(page)).toContainText("Disc −৳ 300.00");

  // New Sale Memo cash drawer shows ONLY actual ৳ 2,000.00 Cash received (plus Disc −৳ 300.00 note)
  await page.goto("/sales/new");
  const drawerRow = main(page).locator("tr", { hasText: "Toyota Premio DueDisc" });
  await expect(drawerRow).toHaveCount(1);
  await expect(drawerRow).toContainText("+৳ 2,000.00");
  await expect(drawerRow).toContainText("Disc −৳ 300.00");

  // Sales Ledger shows Due Paid and Print Invoice reconciles Subtotal 2,500 - Discount 500 - Due paid 2,000 = 0
  await page.goto("/sales?tab=today");
  const ledgerRow = main(page).locator("table").first().locator("tr", { hasText: "Toyota Premio DueDisc" });
  await expect(ledgerRow).toContainText("Due Paid");
  await expect(ledgerRow).toContainText("৳ 2,000.00 due collected");
  await ledgerRow.getByRole("button", { name: /^Print invoice/ }).click();
  const invoice = page.getByRole("dialog", { name: /Editable Customer Bill/i });
  await expect(invoice).toContainText("৳ 2,500.00");
  await expect(invoice.getByLabel("Discount amount in taka")).toHaveValue("500");
  await expect(invoice).toContainText("Due paid later");
  await expect(invoice).toContainText("Total paid");
  await expect(invoice).toContainText("৳ 2,000.00");
  await expect(invoice).not.toContainText("Balance due");
});

test("a due bill can be a PDF, and the invoice shows the shop's number and who made it", async ({ page }) => {
  const pdf = { name: "bill.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF") };
  await page.goto("/sales/new");
  await pick(page, "Row 1 Staff", "Sumon Sarkar");
  await page.getByLabel("Row 1 Customer Mobile").fill("01755667700");
  await page.getByLabel("Row 1 Car Name").fill("Toyota PDF Bill");
  await pick(page, "Row 1 Vehicle Color", "Black");
  await pick(page, "Row 1 Service", /^Regular Polish \(Sedan\)/);
  await pick(page, "Row 1 Payment Status", /^Due$/);
  await page.getByLabel("Row 1 Due Reference").click();
  await page.getByRole("option", { name: "Karim", exact: true }).click();

  await page.getByLabel("Row 1 Due Bill Photo or PDF").setInputFiles(pdf);
  const viewPdf = main(page).getByRole("button", { name: "View PDF" });
  await expect(viewPdf).toBeVisible();
  const [pdfTab] = await Promise.all([page.waitForEvent("popup"), viewPdf.click()]);
  expect(pdfTab.url()).toMatch(/^blob:/);
  await pdfTab.close();

  await page.getByRole("button", { name: "Confirm & Save" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm & Save Memo" }).click();
  await expect(page).toHaveURL("/sales?tab=today");

  const saleRow = main(page).locator("tr", { hasText: "Toyota PDF Bill" });
  await saleRow.getByRole("button", { name: /^Print invoice/ }).click();
  const invoice = page.getByRole("dialog", { name: /Editable Customer Bill/i });
  await expect(invoice).toContainText("01639227150");
  await expect(invoice.getByPlaceholder("Hotline / Phone (optional)")).toHaveCount(0);
  await invoice.getByLabel("Created by").click();
  await expect(page.getByRole("option")).toHaveText(["Rafsun", "Ikti", "Karim", "Hamid", "Emam Manager"]);
  await page.getByRole("option", { name: "Emam Manager" }).click();
  await page.emulateMedia({ media: "print" }); // as it comes out on paper
  await expect(invoice.getByText("Emam Manager", { exact: true }).filter({ visible: true })).toHaveCount(1);
  await expect(invoice.getByLabel("Created by")).toBeHidden(); // the choice box stays off the paper
  await expect(invoice.getByText("01639227150")).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await invoice.getByRole("button", { name: "Close bill print studio" }).click();

  await page.goto("/dues?ref=Karim");
  const dueRow = main(page).locator("tr", { hasText: "Toyota PDF Bill" });
  await dueRow.getByRole("button", { name: "View Due Bill" }).click();
  const viewer = page.getByRole("dialog");
  await expect(viewer).toContainText("This due bill is a PDF.");
  await expect(viewer.getByRole("link", { name: "Download" })).toHaveAttribute("download", /\.pdf$/);
  const [replacedTab] = await Promise.all([page.waitForEvent("popup"), viewer.getByRole("button", { name: "Open PDF" }).click()]);
  expect(replacedTab.url()).toMatch(/^blob:/);
  await replacedTab.close();
});
