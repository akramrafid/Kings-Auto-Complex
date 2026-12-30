import { expect, test } from "@playwright/test";
import { checkAccessibleAndFits, LOGIN_STATE, PASSWORD, signIn } from "./helpers";

test("signing in opens the page that was asked for, and signing out closes the app", async ({ page }) => {
  await page.goto("/dues?filter=pending");
  await expect(page).toHaveURL(/\/login\?next=/);
  await signIn(page);
  await expect(page).toHaveURL("/dues?filter=pending");

  await page.getByRole("button", { name: "Out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/sales/new");
  await expect(page).toHaveURL(/\/login\?next=/);
});

test("the sign-in page is accessible and fits every screen", async ({ page }) => {
  await page.goto("/login");
  await checkAccessibleAndFits(page, "login");
});

test("a wrong password says so and opens nothing", async ({ page }) => {
  await page.goto("/login");
  await signIn(page, "e2e", "not-the-password");
  await expect(page.getByRole("alert").filter({ hasText: "Invalid username or password" })).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("nothing is served without a sign-in, or to a website posing as this PC", async ({ request }) => {
  const signedOut = await request.get("/api/search?q=wash");
  expect(signedOut.status()).toBe(401);
  const posing = await request.get("/login", { headers: { host: "evil.example:3100" } });
  expect(posing.status()).toBe(400);
});

test("a changed password signs out every other browser", async ({ page, browser }) => {
  const other = await (await browser.newContext()).newPage();
  for (const p of [page, other]) {
    await p.goto("/login?next=/account");
    await signIn(p, "e2e-password");
    await expect(p.getByLabel("Current Password")).toBeVisible();
  }
  await page.getByLabel("Current Password").fill(PASSWORD);
  await page.getByLabel("New Password", { exact: true }).fill("a-new-password");
  await page.getByLabel("Confirm New Password").fill("a-new-password");
  await page.getByRole("button", { name: "Update Password" }).click();
  await expect(page.getByText("Password updated.")).toBeVisible();

  await page.goto("/sales");
  await expect(page).toHaveURL("/sales");
  await other.goto("/sales");
  await expect(other).toHaveURL(/\/login/);
});

test("saves a login for the other tests", async ({ page }) => {
  await page.goto("/login");
  await signIn(page);
  await expect(page).toHaveURL("/");
  await page.context().storageState({ path: LOGIN_STATE });
});

test("mobile login enters view-only mode, hides write controls, redirects write routes, and blocks write APIs", async ({ browser }) => {
  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  });
  const page = await mobileCtx.newPage();
  try {
    await page.goto("/login");
    await signIn(page);
    await expect(page).toHaveURL("/");

    // View-Only mode banner is shown
    await expect(page.getByRole("note", { name: "Mobile view-only mode active" })).toBeVisible();

    // Open mobile menu: New Sale Memo is hidden while read-only ledgers remain accessible
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await expect(page.getByRole("link", { name: "New Sale Memo", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Dues", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Dues", exact: true }).click();
    await expect(page).toHaveURL("/dues");

    // Counter Dues shows bills & reference bays, but NO Receive / payment collection controls
    await expect(page.locator("main")).toContainText("Counter Dues");
    await expect(page.locator("main").getByRole("button", { name: "Receive" })).toHaveCount(0);

    // Direct navigation to write-only routes redirects cleanly to the read-only ledger
    await page.goto("/sales/new");
    await expect(page).toHaveURL("/sales");
    await expect(page.locator("main").getByRole("link", { name: "New Sale Memo" })).toHaveCount(0);
    await expect(page.locator("main").getByRole("button", { name: /^Delete sale/ })).toHaveCount(0);

    await page.goto("/expenses/new");
    await expect(page).toHaveURL("/expenses");

    await page.goto("/account");
    await expect(page.locator("main")).toContainText("Password changes are locked in mobile View-Only mode");
    await expect(page.getByRole("button", { name: "Update Password" })).toHaveCount(0);

    // Write APIs return 403 Forbidden in mobile read-only mode
    const liveRes = await mobileCtx.request.post("/api/sales/live", {
      data: { saleDate: "2026-12-24", row: {} },
    });
    expect(liveRes.status()).toBe(403);

    const remRes = await mobileCtx.request.post("/api/sales/removed", {
      data: { saleDate: "2026-12-24", reason: "Trying from phone" },
    });
    expect(remRes.status()).toBe(403);

    // Mobile user can still sign out cleanly
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await page.getByRole("button", { name: "Out" }).click();
    await expect(page).toHaveURL(/\/login/);
  } finally {
    await mobileCtx.close();
  }
});

test("full-access mobile admin can edit from phone without view-only restrictions", async ({ browser }) => {
  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  });
  const page = await mobileCtx.newPage();
  try {
    await page.goto("/login");
    await signIn(page, "e2e-mobile-admin");
    await expect(page).toHaveURL("/");

    // No View-Only banner on mobile for full-access admin
    await expect(page.getByRole("note", { name: "Mobile view-only mode active" })).toHaveCount(0);

    // Navigation drawer keeps New Sale Memo and all write routes accessible
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await expect(page.getByRole("link", { name: "New Sale Memo", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "New Sale Memo", exact: true }).click();
    await expect(page).toHaveURL("/sales/new");
    await expect(page.getByRole("button", { name: "Confirm & Save" })).toBeVisible();

    // Counter Dues shows Receive payment controls on phone
    await page.goto("/dues");
    await expect(page.locator("main").getByRole("button", { name: "Receive" }).first()).toBeVisible();

    // Account page reflects Full Access and keeps Change Password unlocked
    await page.goto("/account");
    await expect(page.locator("main")).toContainText("Full Access (Phone, Tablet & PC)");
    await expect(page.getByRole("button", { name: "Update Password" })).toBeVisible();

    // Write APIs are NOT blocked with 403 (payload validation returns 400, proving auth passed)
    const liveRes = await mobileCtx.request.post("/api/sales/live", {
      data: { saleDate: "2026-12-24", row: {} },
    });
    expect(liveRes.status()).toBe(400);

    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await page.getByRole("button", { name: "Out" }).click();
    await expect(page).toHaveURL(/\/login/);
  } finally {
    await mobileCtx.close();
  }
});

test("on a phone, the admin account doesn't see today's takings, and Rafsun's account does", async ({ browser }) => {
  const strip = "Received Today (Sales + Dues)";
  for (const [username, sees] of [["e2e", false], ["e2e-mobile-admin", true]] as const) {
    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    });
    const page = await phone.newPage();
    await page.goto("/login");
    await signIn(page, username);
    await expect(page).toHaveURL("/");
    await expect(page.getByText(strip)).toHaveCount(sees ? 1 : 0);
    await phone.close();
  }
});

test("on a computer, the admin account sees today's takings", async ({ page }) => {
  await page.goto("/login");
  await signIn(page);
  await expect(page.getByText("Received Today (Sales + Dues)")).toBeVisible();
});
