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
