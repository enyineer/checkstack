import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Home on a fresh install ("Needs attention", pinned dashboards).
 *
 * Home is one page: the title "Home" with the verdict bar (the welcome card while there is no system) and the triage list
 * ("Needs attention", only when something needs attention), then the lower
 * band (the tour card, "Your dashboards", which is empty until the user pins a
 * dashboard). A fresh install has nothing red, so the lower band is expanded. This spec goes DEEPER than `smoke.spec.ts`
 * (which only proves the app shell boots).
 *
 * Runs in the authenticated `chromium` project (admin session from
 * `auth.setup.ts`) against a freshly-reset `checkstack_e2e` database, so there
 * are NO systems and NO pinned dashboards.
 *
 * Selectors come from the real component source (roles / accessible names):
 * - `PageLayout` renders "Home" as the page heading (the one h1).
 * - `PinnedDashboardsSection` renders "Your dashboards" as an <h2> and its
 *   empty state title as a <p>.
 *
 * Serial: tests share one browser context.
 */

test.describe.configure({ mode: "serial" });

// Screenshots are captured light-theme at 1440x900.
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const NAV_TIMEOUT = 30_000;

test.describe("home on a fresh install", () => {
  test("Home renders the triage list and the empty pinned dashboards", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(
      page.getByRole("heading", { name: "Home", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("heading", { name: "Your dashboards", level: 2 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    // A fresh install has no dashboards at all, so the section says so and
    // points to Dashboards instead of offering a picker with nothing in it.
    await expect(
      page.getByText("No dashboards yet", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Add a dashboard" }),
    ).toHaveCount(0);

    // Nothing to watch yet: one card says how to start, in place of a verdict
    // about systems that do not exist, and no zero is shown.
    await expect(
      page.getByRole("heading", { name: "Welcome to Checkstack", level: 2 }),
    ).toHaveCount(1);
    await expect(
      page.getByRole("link", { name: "Add a system" }).first(),
    ).toHaveAttribute("href", "/systems/new");
    await expect(page.getByRole("group", { name: "Health verdict" })).toHaveCount(0);

    // "Customize home" lists the lower band.
    await expect(
      page.getByRole("button", { name: /Customize home/ }),
    ).toBeVisible();

    // Home has no view switch and no built-in dashboard anymore.
    await expect(page.getByLabel("Home view")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Recent activity" }),
    ).toHaveCount(0);

    // Sanity: we are on the real Home, not the catch-all 404 or a crash.
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(
      "This page failed to load",
    );

    // The all-clear Home: nothing needs attention. Captured for the docs
    // screenshots (light theme, 1440x900, the harness viewport).
    await page.screenshot({
      path: process.env.SHOTS_DIR
        ? `${process.env.SHOTS_DIR}/home-all-clear.png`
        : undefined,
    });
  });

  test("an old ?view=dashboard link still opens Home", async ({ page }) => {
    await page.goto("/?view=dashboard");
    await expect(
      page.getByRole("heading", { name: "Home", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
  });
});
