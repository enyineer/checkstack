import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Old URLs keep working.
 *
 * Every route moved to a flat-noun URL declares its old paths as `legacy`
 * patterns; the shell registers a client-side `<Navigate replace>` for each.
 * This spec deep-links a few pre-IA URLs (bookmarks, links in old notification
 * emails) and asserts the browser lands on the canonical page with the query
 * string intact and never on the "Page not found" page. The full old -> new
 * table is unit-tested in `scripts/ia-redirect-table.test.ts`; this is the
 * in-browser smoke check that the redirect routes are actually mounted.
 *
 * Runs in the authenticated `chromium` project (admin session). No data
 * prerequisites.
 */

const NAV_TIMEOUT = 30_000;

const CASES: ReadonlyArray<{ from: string; to: RegExp }> = [
  { from: "/catalog/", to: /\/systems$/ },
  { from: "/incident/config", to: /\/incidents$/ },
  {
    from: "/auth/settings?tab=applications",
    to: /\/settings\/access\/applications$/,
  },
  { from: "/healthcheck/config", to: /\/health-checks$/ },
  { from: "/ai/chat", to: /\/assistant$/ },
  { from: "/automations/new", to: /\/automations\/templates$/ },
  {
    from: "/infrastructure/config?tab=cache",
    to: /\/settings\/queue-and-cache\/cache$/,
  },
  // Object pages got their own word, so a secret or a provider can never hide
  // behind a section of the page. The query and the hash stay.
  {
    from: "/settings/secrets/DB_PASSWORD?tab=usage#history",
    to: /\/settings\/secrets\/secret\/DB_PASSWORD\?tab=usage#history$/,
  },
  {
    from: "/settings/integrations/integration-webex.webex",
    to: /\/settings\/integrations\/provider\/integration-webex\.webex$/,
  },
  // Pages that became tabs of another page.
  { from: "/settings/updates", to: /\/settings\/about\/updates$/ },
  { from: "/settings/usage-reporting", to: /\/settings\/about\/usage-reports$/ },
  { from: "/settings/backstage-links", to: /\/settings\/backstage\/links$/ },
];

test.describe("legacy URL redirects", () => {
  for (const { from, to } of CASES) {
    test(`${from} redirects to its canonical page`, async ({ page }) => {
      await page.goto(from, { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(to, { timeout: NAV_TIMEOUT });
      await expect(
        page.getByRole("heading", { name: "Page not found" }),
      ).toHaveCount(0);
    });
  }

  test("a secret that is named like a section of the page opens", async ({ page }) => {
    for (const name of ["storage", "list"]) {
      const created = await page.request.post("/api/secrets/createSecret", {
        data: { json: { name, value: "e2e" } },
      });
      // A retry finds the secret of the first try; the page below is the check.
      expect([200, 409]).toContain(created.status());
      await page.goto(`/settings/secrets/secret/${name}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible({
        timeout: NAV_TIMEOUT,
      });
      await expect(page).toHaveURL(new RegExp(`/settings/secrets/secret/${name}$`));
    }
    // The section keeps its own address.
    await page.goto("/settings/secrets/storage", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Secrets", level: 1 })).toBeVisible({
      timeout: NAV_TIMEOUT,
    });
  });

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
