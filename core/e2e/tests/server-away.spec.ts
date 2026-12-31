import { test, expect, type Page } from "@checkstack/test-utils-frontend/playwright";
import { expectNoErrorBoundary } from "./support/shell";

/**
 * The server is away for a while: it restarts, or the connection is gone. The
 * app says so, keeps trying, and comes back to the page the person was on. It
 * never takes the missing answer for "signed out". A fault on a public page
 * says nothing about its reason.
 *
 * The requests are cut in the browser, so no other spec notices.
 */
const NOT_REACHED = "Checkstack cannot be reached. Trying again...";
const API = "**/api/**";
/** The app waits up to 30 seconds between two tries. */
const RECOVERY_TIMEOUT = 40_000;

/** Record every address the page ever had, so a short visit to sign-in counts. */
function watchAddresses({ page }: { page: Page }): string[] {
  const seen: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) seen.push(new URL(frame.url()).pathname);
  });
  return seen;
}

test.describe("the server is away", () => {
  test.setTimeout(120_000);

  for (const [name, status] of [
    ["no answer", undefined],
    ["a proxy that answers 503", 503],
  ] as const) {
    test(`${name}: says so and opens the same page when it is back`, async ({ page }) => {
      const addresses = watchAddresses({ page });
      await page.route(API, (route) =>
        status === undefined ? route.abort() : route.fulfill({ status, body: "" }),
      );
      await page.goto("/incidents");
      await expect(page.getByRole("button", { name: "Try again now" })).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByRole("status").getByText(/Trying again/)).toBeVisible();
      // "Visible" ignores what lies on top; a trial click does not.
      await page.getByRole("button", { name: "Try again now" }).click({ trial: true });
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 800 });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBe(0);
      }
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.unroute(API);
      await expect(page.getByRole("heading", { level: 1, name: "Incidents" })).toBeVisible({
        timeout: RECOVERY_TIMEOUT,
      });
      expect(addresses.filter((path) => path.startsWith("/auth"))).toEqual([]);
      await expectNoErrorBoundary({ page });
    });
  }

  test("a page that is already open loads by itself when the server is back", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 30_000 });
    await page.route(API, (route) => route.abort());
    await page.getByRole("link", { name: "Incidents" }).first().click();
    await expect(page.getByRole("alert").getByText(NOT_REACHED).first()).toBeVisible({
      timeout: 30_000,
    });
    await page.unroute(API);
    await expect(page.getByText(NOT_REACHED)).toHaveCount(0, { timeout: RECOVERY_TIMEOUT });
    await expect(page).toHaveURL(/\/incidents/);
  });

  test("a page whose code could not be fetched loads by itself when the server is back", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 30_000 });
    const everything = "**/*";
    await page.route(everything, (route) => route.abort());
    await page.getByRole("link", { name: "Incidents" }).first().click();
    await expect(page.getByText(NOT_REACHED).first()).toBeVisible({ timeout: 30_000 });
    await page.unroute(everything);
    await expect(page.getByRole("heading", { level: 1, name: "Incidents" })).toBeVisible({
      timeout: RECOVERY_TIMEOUT,
    });
    await expectNoErrorBoundary({ page });
  });

  test("an answer that nobody is signed in still leads to sign-in", async ({ page }) => {
    await page.route("**/api/auth/get-session*", (route) =>
      route.fulfill({ status: 401, json: { message: "Unauthorized" } }),
    );
    await page.goto("/settings/users");
    await expect(page.getByRole("link", { name: /sign in/i }).or(page.getByLabel("Password")).first())
      .toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/cannot be reached/)).toHaveCount(0);
  });
});

test.describe("a public page whose data fails", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("says that it is not available, without the reason", async ({ page }) => {
    await page.route("**/api/statuspage/**", (route) =>
      route.fulfill({
        status: 500,
        json: {
          json: {
            defined: false,
            code: "INTERNAL_SERVER_ERROR",
            status: 500,
            message: "relation status_pages does not exist",
          },
        },
      }),
    );
    await page.goto("/statuspage/view/server-away");
    await expect(page.getByText("This status page is not available right now.")).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.locator("body")).not.toContainText(/relation|Internal Server Error/);
    await expect(page.getByRole("button", { name: "Details" })).toHaveCount(0);
  });

  test("does not name the product when the server is away", async ({ page }) => {
    await page.route("**/api/statuspage/**", (route) => route.abort());
    await page.goto("/statuspage/view/server-away");
    await expect(page.getByText("This status page is not available right now.")).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.locator("body")).not.toContainText("Checkstack cannot be reached");
  });
});
