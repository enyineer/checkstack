import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Old URLs keep working.
 *
 * Every route moved to a flat-noun URL declares its old paths as `legacy`
 * patterns; the shell registers a client-side `<Navigate replace>` for each.
 * This spec deep-links a few pre-IA URLs (bookmarks, links in old notification
 * emails) and asserts the browser lands on the canonical page with the query
 * string intact and never on the "Route not found" page. The full old -> new
 * table is unit-tested in `scripts/ia-redirect-table.test.ts`; this is the
 * in-browser smoke check that the redirect routes are actually mounted.
 *
 * Runs in the authenticated `chromium` project (admin session). No data
 * prerequisites.
 */

const NAV_TIMEOUT = 30_000;

const CASES: ReadonlyArray<{ from: string; to: RegExp }> = [
  { from: "/catalog/", to: /\/systems$/ },
  { from: "/incident/config", to: /\/incidents\/config$/ },
  {
    from: "/auth/settings?tab=applications",
    to: /\/settings\/access\/applications$/,
  },
  { from: "/healthcheck/config", to: /\/health-checks$/ },
  { from: "/ai/chat", to: /\/assistant$/ },
  { from: "/automations/new", to: /\/automations\/templates$/ },
  {
    from: "/infrastructure/config?tab=cache",
    to: /\/settings\/queue-and-cache\?tab=cache$/,
  },
];

test.describe("legacy URL redirects", () => {
  for (const { from, to } of CASES) {
    test(`${from} redirects to its canonical page`, async ({ page }) => {
      await page.goto(from, { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(to, { timeout: NAV_TIMEOUT });
      await expect(
        page.getByRole("heading", { name: "Route not found" }),
      ).toHaveCount(0);
    });
  }

  test("the redirect replaces history (back does not bounce)", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.goto("/catalog/", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/systems$/, { timeout: NAV_TIMEOUT });
    await page.goBack();
    await expect(page).toHaveURL((url) => url.pathname === "/", {
      timeout: NAV_TIMEOUT,
    });
  });
});
