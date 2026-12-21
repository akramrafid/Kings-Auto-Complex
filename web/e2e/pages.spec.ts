import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const NOVEMBER = "start=2026-11-01&end=2026-11-30";

const PAGES: Record<string, string> = {
  dashboard: "/",
  sale_new: "/sales/new",
  sales_today: "/sales?tab=today",
  sales_range: `/sales?tab=range&${NOVEMBER}`,
  sales_by_service: `/sales?tab=by-service&${NOVEMBER}`,
  sales_all: "/sales?tab=all",
  dues: "/dues",
  dues_pending: "/dues?filter=pending",
  expenses_today: "/expenses?tab=today",
  expenses_range: `/expenses?tab=range&${NOVEMBER}`,
  expenses_all: "/expenses?tab=all",
  expense_new: "/expenses/new",
  expense_edit: "/expenses/16925/edit",
  salary: "/salary",
  salary_pay: "/salary/pay",
  salary_edit: "/salary/1124/edit",
  salary_staff: "/salary/staff",
  salary_report: "/salary/staff/7",
  staff: "/staff",
  staff_new: "/staff/new",
  staff_edit: "/staff/7/edit",
  services: "/services",
  service_new: "/services/new",
  service_edit: "/services/7/edit",
  items: "/items",
  item_new: "/items/new",
  item_edit: "/items/1/edit",
  stock: "/stock",
  stock_move: "/stock/move",
  cars: "/cars",
  car_new: "/cars/new",
  car_edit: "/cars/1/edit",
  estimate: "/estimates/new",
  jobcards: "/job-cards",
  jobcard_new: "/job-cards/new",
  jobcard: "/job-cards/1",
  reports: "/reports",
  monthly: `/reports/monthly?${NOVEMBER}`,
  month_to_month: "/reports/month-to-month",
  account: "/account",
  not_found: "/no-such-page",
};

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

for (const [name, url] of Object.entries(PAGES)) {
  test(`${name} is accessible, clean and fits every screen`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error" && name !== "not_found") errors.push(message.text());
    });
    await page.emulateMedia({ reducedMotion: "reduce" }); // so colours aren't measured halfway through a fade
    const response = await page.goto(url);
    expect(response?.status()).toBe(name === "not_found" ? 404 : 200);

    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
      const { violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
      const found = violations.map((v) => `${theme}: ${v.id} on ${v.nodes.map((n) => n.target.join(" ")).slice(0, 4).join(", ")}`);
      expect.soft(found).toEqual([]);
    }
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));

    for (const width of [1366, 1024, 768, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 768 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect.soft(overflow, `sideways scroll at ${width}px`).toBeLessThanOrEqual(0);
      if (process.env.SCREENSHOTS) {
        await page.screenshot({ path: `../docs/screenshots/after/${width}/${name}.png`, fullPage: true });
      }
    }
    expect(errors).toEqual([]);
  });
}

/** Every path of the old app (docs/FEATURE_INVENTORY.md, appendix B) and where it now opens. */
const OLD_ADDRESSES: Array<[string, string]> = [
  ["/", "/"],
  ["/check_login", "/"], // the login page, which sends a signed-in owner on to the dashboard
  ["/service/", "/services/new"],
  ["/create_service/", "/services"],
  ["/service-list/", "/services"],
  ["/edit-service/7/", "/services/7/edit"],
  ["/delete-service/7/", "/services"],
  ["/update-service/7/", "/services/7/edit"],
  ["/item/", "/items/new"],
  ["/create_item/", "/items"],
  ["/item-list/", "/items"],
  ["/edit-item/1/", "/items/1/edit"],
  ["/delete-item/1/", "/items"],
  ["/update-item/1/", "/items/1/edit"],
  ["/get-item-qty/?item_id=1", "/api/stock/qty?item_id=1"],
  ["/sell-item/", "/stock/move"],
  ["/car/", "/cars/new"],
  ["/create_car/", "/cars"],
  ["/car-list/", "/cars"],
  ["/edit-car/1/", "/cars/1/edit"],
  ["/delete-car/1/", "/cars"],
  ["/update-car/1/", "/cars/1/edit"],
  ["/stuff/", "/staff/new"],
  ["/create_stuff/", "/staff"],
  ["/stuff-list/", "/staff"],
  ["/edit-stuff/7/", "/staff/7/edit"],
  ["/delete-stuff/7/", "/staff"],
  ["/update-stuff/7/", "/staff/7/edit"],
  ["/sale/", "/sales/new"],
  ["/create_sale/", "/sales/new"],
  ["/sales-list/", "/sales?tab=today"],
  ["/sales-list-month/", "/sales?tab=by-service"],
  ["/sales-list-previous/", "/sales?tab=range"],
  ["/sales-list-all/", "/sales?tab=all"],
  ["/dues-list/", "/dues"],
  ["/dues-list-pending/", "/dues?filter=pending"],
  ["/edit-sale/1/", "/sales"],
  ["/delete-sale/1/", "/sales"],
  ["/update_due/1/", "/dues"],
  ["/cost/", "/expenses/new"],
  ["/create_cost/", "/expenses/new"],
  ["/costs-list/", "/expenses?tab=all"],
  ["/costs-list-day/", "/expenses?tab=today"],
  ["/costs-list-month/", "/expenses?tab=range"],
  ["/edit-cost/16925/", "/expenses/16925/edit"],
  ["/delete-cost/16925/", "/expenses"],
  ["/update-cost/16925/", "/expenses/16925/edit"],
  ["/salary/", "/salary"],
  ["/salary/view", "/salary/staff"],
  ["/salary_report/7/", "/salary/staff/7"],
  ["/create_salary/", "/salary/pay"],
  ["/getSalaryInfo/7", "/api/salary/7"],
  ["/salary-list/", "/salary"],
  ["/edit-salary/1124/", "/salary/1124/edit"],
  ["/delete-salary/1124/", "/salary"],
  ["/update-salary/1124/", "/salary/1124/edit"],
  ["/stock/", "/stock"],
  ["/create_stock/", "/stock/move"],
  ["/stock_list/", "/stock"],
  ["/edit_stock/1/", "/stock"],
  ["/delete_stock/1/", "/stock"],
  ["/update_stock/1/", "/stock"],
  ["/search_stock/", "/stock"],
  ["/bill/", "/estimates/new"],
  ["/job-card/", "/job-cards/new"],
  ["/create_jobcard/", "/job-cards/new"],
  ["/jobcard_list/", "/job-cards"],
  ["/view_jobcard/1", "/job-cards/1"],
  ["/search_jobcard/", "/job-cards"],
  ["/delete_jobcard/1", "/job-cards"],
  ["/monthly-statement/", "/reports/monthly"],
  ["/month-to-month-statement/", "/reports/month-to-month"],
  ["/reports/", "/reports"],
];

test("all 73 old addresses open their new page, and none of them changes data", async ({ page }) => {
  expect(OLD_ADDRESSES).toHaveLength(73);
  const landed = await Promise.all(
    OLD_ADDRESSES.map(async ([old]) => {
      const response = await page.request.get(old);
      const { pathname, search } = new URL(response.url());
      return [old, `${pathname}${search}`, response.status()];
    })
  );
  expect(landed).toEqual(OLD_ADDRESSES.map(([old, now]) => [old, now, 200]));
  await page.goto("/salary/1124/edit"); // an old "delete" link deleted nothing
  await expect(page.locator("main")).toContainText("1124");
});
