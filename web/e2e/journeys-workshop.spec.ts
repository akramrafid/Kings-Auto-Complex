import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { amount, countPrints, printedPages } from "./helpers";

const main = (page: Page) => page.locator("main");

test("stock goes up when bought, down when sold, and never below zero", async ({ page }) => {
  await page.goto("/items/new");
  await page.getByLabel("Item Name").fill("Oil filter");
  await page.getByLabel(/Unit Buy Cost/).fill("300");
  await page.getByLabel(/Unit Sale Charge/).fill("450");
  await page.getByRole("button", { name: "Create Item" }).click();
  await expect(page).toHaveURL("/items");

  const confirm = main(page).locator("form").getByRole("button").last();
  const enter = async (kind: "Buy" | "Sell", quantity: string) => {
    await page.goto("/stock/move");
    await page.getByRole("button", { name: new RegExp(`^${kind}`) }).click();
    await page.getByLabel(/Quantity/).fill(quantity);
  };
  await enter("Buy", "5");
  await confirm.dblclick(); // moves once
  await expect(page).toHaveURL("/stock");
  await expect(page.getByRole("spinbutton", { name: /quantity/i })).toHaveValue("5");
  await enter("Sell", "2");
  await confirm.click();
  await expect(page).toHaveURL("/stock");
  await expect(page.getByRole("spinbutton", { name: /quantity/i })).toHaveValue("3");
  await enter("Sell", "10");
  await expect(confirm).toBeDisabled();
});

test("a job card is saved, found, printed on one page and deleted", async ({ page }) => {
  for (const customer of ["Karim Hossain", "Deleted Later"]) {
    await page.goto("/job-cards/new");
    await page.getByLabel("Customer Name").fill(customer);
    await page.getByLabel("Phone").fill("01700000001");
    await page.getByLabel("Vehicle Name").fill("Toyota Axio");
    await page.getByLabel("Request 1").fill("AC not cooling");
    await page.getByLabel("Labor Charge 1").fill("1500");
    await page.getByLabel("Labor Charge 1").press("Enter");
    await page.getByLabel("Request 2").fill("Engine noise");
    await page.getByLabel("Labor Charge 2").fill("800");
    await page.getByLabel("Diagnosis 1").fill("Compressor clutch worn");
    await page.getByLabel("Material description 1").fill("AC gas");
    await page.getByRole("button", { name: "Save Job Card" }).first().dblclick(); // saves once
    await expect(page).toHaveURL(/\/job-cards\/\d+$/);
    await expect(main(page)).toContainText("৳ 2,300.00");
  }
  await page.goto("/job-cards/1");
  await expect(main(page)).toContainText("Karim Hossain");
  expect(await printedPages(page)).toBe(1);

  await page.goto("/job-cards");
  await main(page).getByRole("searchbox").fill("Deleted");
  await main(page).getByRole("searchbox").press("Enter");
  await expect(main(page).locator("tbody tr")).toHaveCount(1);
  await main(page).getByRole("button", { name: /^Delete job card/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete Job Card" }).click();
  await expect(main(page)).not.toContainText("Deleted Later");
  await page.goto("/job-cards");
  await expect(main(page).locator("tbody tr")).toHaveCount(1);
});

test("an estimate adds up, prints on one page and isn't saved", async ({ page }) => {
  const prints = await countPrints(page);
  await page.goto("/estimates/new");
  await page.getByLabel("Name", { exact: true }).fill("Karim Hossain");
  await page.getByLabel("Line 1 Description").fill("Brake pads");
  await page.getByLabel("Line 1 Taka").fill("2500");
  await page.getByRole("button", { name: "Add Line Item" }).click();
  await page.getByLabel("Line 2 Description").fill("Fitting");
  await page.getByLabel("Line 2 Taka").fill("500");
  await expect(main(page)).toContainText("3,000.00");
  await page.getByRole("button", { name: "Print A4 Estimate" }).click();
  expect(prints()).toBe(1);
  expect(await printedPages(page)).toBe(1);
  page.on("dialog", (dialog) => dialog.accept());
  await page.reload();
  await expect(page.getByLabel("Line 1 Description")).toHaveValue("");
});

test("services, staff and cars can be added and edited; ones with history are kept", async ({ page }) => {
  await page.goto("/services/new");
  await page.getByLabel("Service Name").fill("Ceramic coat");
  await page.getByLabel(/Standard Charge/).fill("9000");
  await page.getByRole("button", { name: "Create Service" }).click();
  await expect(page).toHaveURL("/services");
  await page.getByRole("link", { name: "Edit Ceramic coat" }).click();
  await page.getByLabel(/Standard Charge/).fill("9500");
  await main(page).getByRole("button", { name: /Save|Update/ }).click();
  await expect(main(page).locator("tr", { hasText: "Ceramic coat" })).toContainText("9,500.00");
  await page.getByRole("button", { name: "Delete Ceramic coat" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete Service" }).click();
  await expect(main(page)).not.toContainText("Ceramic coat");
  // A service with sales offers "Deactivate" instead of a delete that would take the sales with it
  await expect(page.getByRole("button", { name: "Delete Full Wash (Sedan)", exact: true })).toHaveCount(0);

  await page.goto("/staff/new");
  await page.getByLabel("Staff Name").fill("New Helper");
  await page.getByLabel(/Monthly Salary/).fill("8000");
  await page.getByLabel("Address").fill("Agrabad");
  await page.getByRole("button", { name: "Add Staff Member" }).click();
  await expect(page).toHaveURL("/staff");
  await expect(main(page).locator("tr", { hasText: "New Helper" })).toContainText("8,000.00");

  // Staff Directory summary counts, Active Monthly Salary, and Active / Inactive divider
  const activeSalaryLabel = main(page)
    .locator("tr[data-staff-section='active']")
    .getByText(/Active Total Salary:/);
  const activePayrollBefore = await amount(activeSalaryLabel);
  const sumonRow = main(page).locator("tr", { hasText: "Sumon Sarkar" }).first();
  const sumonId = (await sumonRow.locator("td").first().innerText()).trim();
  const sumonSalary = await amount(sumonRow.locator("td").nth(5));
  await sumonRow.getByRole("button", { name: "Deactivate" }).click();
  await expect(main(page).locator("tr[data-staff-section='inactive']")).toBeVisible();
  await expect.poll(() => amount(activeSalaryLabel)).toBe(activePayrollBefore - sumonSalary);

  // Filter tabs separate Active and Inactive cleanly
  const filterGroup = main(page).getByRole("group", { name: "Filter staff by status" });
  const sumonById = main(page).locator("tr", { hasText: sumonId });
  await filterGroup.getByRole("button", { name: /^Inactive/ }).click();
  await expect(sumonById).toHaveCount(1);
  await expect(main(page).locator("tr", { hasText: "New Helper" })).toHaveCount(0);
  await filterGroup.getByRole("button", { name: /^Active/ }).click();
  await expect(main(page).locator("tr", { hasText: "New Helper" })).toHaveCount(1);
  await expect(sumonById).toHaveCount(0);
  await filterGroup.getByRole("button", { name: /^All/ }).click();

  // Restore staff member so roster returns to original state and Active Monthly Salary updates back
  await sumonById.getByRole("button", { name: "Restore" }).click();
  await expect(sumonById).toContainText("Active");
  await expect.poll(() => amount(activeSalaryLabel)).toBe(activePayrollBefore);

  await page.goto("/cars/new");
  await page.getByLabel("Car Name").fill("Toyota Noah");
  await page.getByLabel("Car Color").fill("Pearl white");
  await page.getByRole("button", { name: "Add Car" }).click();
  await expect(page).toHaveURL("/cars");
  await expect(main(page)).toContainText("Toyota Noah");
});

test("the menu opens and closes on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("link", { name: "Stock Register" }).click();
  await expect(page).toHaveURL("/stock");
  await expect(page.getByRole("button", { name: "Close navigation menu" })).toHaveCount(0);
});

test("leaving a half-typed memo asks first", async ({ page }) => {
  await page.goto("/sales/new");
  await page.getByLabel("Row 1 Car Name").fill("Toyota Axio");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "Dues", exact: true }).click();
  await expect(page).toHaveURL("/sales/new");
  await expect(page.getByLabel("Row 1 Car Name")).toHaveValue("Toyota Axio");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("link", { name: "Dues", exact: true }).click();
  await expect(page).toHaveURL("/dues");
});

test("the calendar sets only the date being picked", async ({ page }) => {
  await page.goto("/reports/monthly?start=2026-12-10&end=2026-12-28");
  const start = page.getByLabel("Start Date");
  const end = page.getByLabel("End Date");
  const day = (iso: string) => page.locator(`td[data-day="${iso}"] button`);
  await start.click();
  await day("2026-12-16").click();
  await expect(start).toHaveValue("2026-12-16");
  await expect(end).toHaveValue("2026-12-28"); // was overwritten with the start date
  await day("2026-12-20").click();
  await expect(end).toHaveValue("2026-12-20");
  await end.click();
  await day("2026-12-24").click();
  await expect(start).toHaveValue("2026-12-16");
  await expect(end).toHaveValue("2026-12-24");
  await start.click();
  await day("2026-12-26").click(); // past the end date, which must be picked again
  await expect(end).toHaveValue("");
  await day("2026-12-26").click(); // a single day is still possible
  await expect(end).toHaveValue("2026-12-26");
});

test("a date range prints every row and is remembered for next time", async ({ page }) => {
  const prints = await countPrints(page);
  await page.goto("/sales?tab=range");
  await page.getByLabel("Start Date").fill("2026-11-01");
  await page.getByLabel("End Date").fill("2026-11-30");
  await page.getByRole("button", { name: "Apply Range" }).click();
  await expect(page).toHaveURL(/start=2026-11-01/);
  await expect(main(page).locator("tbody tr")).toHaveCount(20);
  const paging = await main(page).getByText(/ records · Page 1 of /).innerText(); // "1,234 records · Page 1 of 62"
  const all = Number(paging.split(" ")[0]?.replaceAll(",", ""));
  expect(all).toBeGreaterThan(100);
  await page.getByRole("button", { name: "Print A4", exact: true }).click();
  await expect(main(page).locator("tbody tr")).toHaveCount(all);
  await expect.poll(prints).toBe(1);
  expect(await printedPages(page)).toBeGreaterThan(5);

  await page.goto("/sales?tab=range");
  await expect(page.getByLabel("Start Date")).toHaveValue("2026-11-01");
  await page.goto("/expenses?tab=range"); // each report remembers its own
  await expect(page.getByLabel("Start Date")).not.toHaveValue("2026-11-01");
});

test("staff-wise report opens from Reports Hub, filters custom dates, and shows single-staff daily breakdown", async ({ page }) => {
  await page.goto("/reports");
  await main(page).getByRole("link", { name: /Staff-Wise Report/ }).click();
  await expect(page).toHaveURL(/\/reports\/staff/);
  await expect(main(page).getByRole("heading", { name: "Staff-Wise Report", level: 1 })).toBeVisible();

  // Apply custom date range for November 2026 (rich seed data)
  await page.getByLabel("Start Date").fill("2026-11-01");
  await page.getByLabel("End Date").fill("2026-11-30");
  await page.getByRole("button", { name: "Apply Range" }).click();
  await expect(page).toHaveURL(/start=2026-11-01&end=2026-11-30/);

  // Top table has Date, Staff, Cars, Service, Taka columns and populated rows
  const workTable = main(page).locator("table").first();
  await expect(workTable.locator("thead")).toContainText(/Date.*Staff.*Cars.*Service.*Taka/s);
  expect(await workTable.locator("tbody tr").count()).toBeGreaterThan(0);

  // Single Staff Daily Breakdown sits below the table with date, cars, services & value
  const breakdown = main(page).locator("#single-staff-breakdown");
  await expect(breakdown.getByRole("heading", { name: "Single Staff Daily Breakdown" })).toBeVisible();
  const dailyTable = breakdown.locator("table");
  await expect(dailyTable.locator("thead")).toContainText(/Date.*Cars Worked.*Services Provided.*Value of Service/s);
  expect(await dailyTable.locator("tbody tr").count()).toBeGreaterThan(0);

  // Expand the first day's car details and verify car items show up
  const firstDayRow = dailyTable.locator("tbody tr").first();
  await firstDayRow.getByRole("button", { name: /^View \d+ cars?$/ }).click();
  const hideBtn = firstDayRow.getByRole("button", { name: "Hide car details" });
  await expect(hideBtn).toHaveAttribute("aria-expanded", "true");
  expect(await firstDayRow.locator("ul li").count()).toBeGreaterThan(0);

  // Switch to another active technician via 1-click pill
  const pills = breakdown.locator("button[aria-pressed]");
  const pillCount = await pills.count();
  if (pillCount > 1) {
    const secondPill = pills.nth(1);
    await secondPill.click();
    await expect(secondPill).toHaveAttribute("aria-pressed", "true");
    await expect(dailyTable.locator("tbody tr").first()).toBeVisible();
  }
});

test("monthly statement payments received supports custom date-to-date range", async ({ page }) => {
  await page.goto("/reports/monthly?start=2026-11-01&end=2026-11-30");
  const paymentsGroup = main(page).getByRole("group", { name: "Payments received period" });
  await paymentsGroup.getByRole("button", { name: "Custom" }).click();
  await expect(main(page)).toContainText("Payments Received (01 Nov 2026 – 30 Nov 2026)");

  await page.getByLabel("From Date").fill("2026-11-01");
  await page.getByLabel("To Date").fill("2026-11-10");
  await main(page).getByRole("button", { name: "Apply", exact: true }).click();
  await expect(main(page)).toContainText("Payments Received (01 Nov 2026 – 10 Nov 2026)");
  await expect(main(page).getByText("Total Received (Sales + Dues Collected)")).toBeVisible();
});

test("account page shows database status and downloads a verified local SQLite backup", async ({ page }, testInfo) => {
  await page.goto("/account");
  await expect(main(page).getByRole("heading", { name: "Database & Local Copy" })).toBeVisible();
  const downloadPromise = page.waitForEvent("download", { timeout: 30_000 });
  await main(page).getByRole("button", { name: "Download Local Backup (.sqlite3)" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^kings-auto-backup-\d{8}-\d{6}\.sqlite3$/);
  const saved = testInfo.outputPath("backup.sqlite3");
  await download.saveAs(saved);
  const header = fs.readFileSync(saved).subarray(0, 16).toString("utf8");
  expect(header).toBe("SQLite format 3\0");
});
