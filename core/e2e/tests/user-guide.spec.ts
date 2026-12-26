import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * In-app user guide. Guards the regression where the docs links 404'd in the
 * app: the backend serves the Astro Starlight build same-origin at
 * `/checkstack/*`. If that serving breaks (or a doc page the app links to is
 * renamed), these fail instead of users hitting a 404.
 */
// The docs site is documentation, not app data: its pages quote sample UUIDs
// in code examples, which the id-leak guard must not flag.
test.use({ idLeakGuard: false });

test.describe("in-app user guide", () => {
  test("serves the Starlight docs at /checkstack/user-guide/ (not a 404)", async ({
    page,
  }) => {
    const res = await page.goto("/checkstack/user-guide/");
    expect(res?.status()).toBe(200);

    // The app's catch-all 404 renders "Page not found"; the real docs page
    // must NOT.
    await expect(page.locator("body")).not.toContainText("Page not found");
    // Starlight marks the document with its layout attributes - a strong signal
    // we got the real docs page, not the SPA shell.
    await expect(page.locator("html")).toHaveAttribute("data-has-sidebar");
  });

  test("a deep-linked docs page resolves in-app", async ({ page }) => {
    // The exact page the automation service-account picker links to.
    const res = await page.goto(
      "/checkstack/user-guide/concepts/teams-and-access/",
    );
    expect(res?.status()).toBe(200);
    await expect(page.locator("body")).not.toContainText("Page not found");
  });

  test("the account menu's Documentation item opens the user guide", async ({
    page,
  }) => {
    await page.goto("/");
    // The Porcelain sidebar has no Docs entry; the account menu's Help section
    // carries "Documentation", which opens the user guide in a new tab.
    await page.getByRole("button", { name: "Account menu for" }).click();
    const popupPromise = page.waitForEvent("popup");
    await page.getByRole("menuitem", { name: /Documentation/ }).click();
    const popup = await popupPromise;
    await expect(popup).toHaveURL(/\/checkstack\/user-guide\/?$/);
    await popup.close();
  });

  test("an unknown /checkstack/ path returns the docs 404, not the SPA shell", async ({
    page,
  }) => {
    // The `/checkstack/*` namespace is the docs site; a missing doc must return a
    // real 404 (Starlight's 404 page), not fall through to the SPA catch-all and
    // 200 the app shell.
    const res = await page.goto("/checkstack/this-page-does-not-exist-xyz/");
    expect(res?.status()).toBe(404);
    // Both 404 pages say "Page not found", so tell them apart by the layout:
    // Starlight marks its own pages (the 404 included) with "data-theme" and
    // "data-has-hero"; the SPA shell has neither.
    await expect(page.locator("html")).toHaveAttribute("data-has-hero");
    await expect(page.getByRole("heading", { name: "404", level: 1 })).toBeVisible();
  });
});
