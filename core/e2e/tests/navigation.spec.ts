import type { Page } from "@playwright/test";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Navigation, sidebar & access (cross-cutting).
 *
 * Exercises the authenticated app shell: the left SIDEBAR (`navigation
 * "Main"`) lists the seven IA roots (Home, Systems, Monitors, Problems,
 * Incidents, Explore, Automations), each with an expand toggle for its children, plus Settings at
 * the bottom; its entries navigate to the right SPA routes (rendering the
 * destination `<h2>` from `PageLayout`, never the catch-all "Route not
 * found"); the account menu is ACCOUNT-ONLY (no feature nav); the global search
 * affordance is in the top bar. Edge cases: an unknown route renders NotFound,
 * and the AI chat route renders its shell with no model.
 *
 * Runs in the authenticated `chromium` project (admin session from
 * `auth.setup.ts`) at the default desktop viewport, so the sidebar is visible
 * (it is `hidden md:flex`). No data prerequisites.
 */

test.describe.configure({ mode: "serial" });

// Matches the onboarded admin created by auth.setup.ts (support/auth.ts).
const ADMIN_NAME = "E2E Admin";

/** The docked sidebar's primary navigation. */
const sidebarNav = (page: Page) =>
  page.getByRole("navigation", { name: "Main", exact: true });

/**
 * A level-1 sidebar entry. A root may carry a problem badge that joins its
 * accessible name ("Incidents 1 open incident"), so match the label at the
 * start of the name.
 */
const rootLink = (page: Page, label: string) =>
  sidebarNav(page)
    .getByRole("link", {
      name: new RegExp(String.raw`^${label}(?:\s|$)`),
    })
    // Roots carry `data-tour="nav:node:<id>"`; children carry `nav:route:`.
    // Another spec's dashboard listed under Home can share a root's name
    // ("Home wording dashboard"), so never match on the name alone.
    .and(page.locator('[data-tour^="nav:node:"]'));

/**
 * Reveal a root's children. A root other than the active one is collapsed
 * behind an "Expand <root>" toggle; the ACTIVE root is always open and has no
 * toggle. Clicking only when the toggle exists keeps the helper independent of
 * which page the test started on (and of any persisted collapse state).
 */
async function expandRoot(page: Page, label: string): Promise<void> {
  const toggle = sidebarNav(page).getByRole("button", {
    name: `Expand ${label}`,
    exact: true,
  });
  // Wait for the sidebar to render the toggle: counting it right after
  // navigation races the shell and silently skips the expand.
  await toggle.waitFor({ state: "visible", timeout: 15_000 });
  await toggle.click();
}

test.describe("navigation, sidebar & access", () => {
  test("the app shell renders the logo and the global search affordance", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(
      page.getByRole("banner"),
    ).toBeVisible();

    const search = page.getByRole("button", { name: "Open search" });
    await expect(search).toBeVisible();
    await expect(search).toContainText("Search");

    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toHaveCount(0);
  });

  test("the sidebar lists grouped feature navigation", async ({ page }) => {
    await page.goto("/");

    const sidebar = sidebarNav(page);
    await expect(sidebar).toBeVisible({ timeout: 15_000 });

    // The seven IA roots are links directly in the rail.
    for (const name of [
      "Home",
      "Systems",
      "Monitors",
      "Problems",
      "Incidents",
      "Explore",
      "Automations",
    ]) {
      await expect(rootLink(page, name)).toBeVisible();
    }

    // Roots other than the active one (Home) collapse their children behind
    // an expand toggle; expanding Monitors reveals its child entries. The
    // count of children is data-driven (plugins contribute them), so assert
    // only on the entry this spec follows.
    await expect(
      sidebar.getByRole("button", { name: "Expand Monitors", exact: true }),
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Health checks", exact: true }),
    ).toHaveCount(0);
    await expandRoot(page, "Monitors");
    await expect(
      sidebar.getByRole("link", { name: "Health checks", exact: true }),
    ).toBeVisible();

    // Settings sits at the bottom of the sidebar, outside the root list: the
    // link to /settings that lives in the docked sidebar (<aside>).
    await expect(page.locator('aside a[href="/settings"]').first()).toBeVisible();
    await expect(
      page.locator('aside a[href="/settings"]').first(),
    ).toContainText("Settings");
  });

  test("the user menu is account-only (account items present, no feature nav)", async ({
    page,
  }) => {
    await page.goto("/");

    await page.getByRole("button", { name: ADMIN_NAME }).click();

    // The desktop user menu is a Radix Popover (role="dialog") whose entries
    // are role="menuitem" - NOT a role="menu" (asserting `getByRole("menu")`
    // matches nothing, so a `toHaveCount(0)` on it can never fail).
    const menu = page.getByRole("dialog");
    await expect(menu).toBeVisible({ timeout: 15_000 });

    // Account actions live here: assert real, contributed items.
    const items = menu.getByRole("menuitem");
    await expect(items.first()).toBeVisible();
    await expect(
      menu.getByRole("menuitem", { name: "Sign out" }),
    ).toBeVisible();
    await expect(
      menu.getByRole("menuitem", { name: "About this installation" }),
    ).toBeVisible();

    // The old grouped feature nav moved to the sidebar: no menu item is named
    // after a level-1 root. Anchored regex so "Systems and groups"-style
    // account items could never be mistaken for a root.
    await expect(
      menu.getByRole("menuitem", {
        name: /^(Home|Systems|Monitors|Problems|Incidents|Explore|Automations)$/,
      }),
    ).toHaveCount(0);
    // And the menu is not empty by accident: it has several account entries.
    await expect.poll(() => items.count()).toBeGreaterThanOrEqual(2);
  });

  test("the Automations sidebar entry navigates to the automation list", async ({
    page,
  }) => {
    await page.goto("/");
    await rootLink(page, "Automations").click();

    await expect(page).toHaveURL(/\/automations$/, { timeout: 15_000 });
    await expect(
      page.getByRole("heading", { name: "Automations", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toHaveCount(0);
  });

  test("the Health checks sidebar entry navigates to the config page", async ({
    page,
  }) => {
    await page.goto("/");
    // Health checks is a child of Monitors: expand the root, then follow it.
    const sidebar = sidebarNav(page);
    await expandRoot(page, "Monitors");
    await sidebar
      .getByRole("link", { name: "Health checks", exact: true })
      .click();

    await expect(page).toHaveURL(/\/health-checks$/, { timeout: 15_000 });
    await expect(
      page.getByRole("heading", { name: "Health Checks", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toHaveCount(0);
  });

  test("the Systems sidebar entry navigates to the catalog page", async ({
    page,
  }) => {
    await page.goto("/");
    await rootLink(page, "Systems").click();

    await expect(page).toHaveURL(/\/systems$/, { timeout: 15_000 });
    await expect(
      page.getByRole("heading", { name: "Systems", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toHaveCount(0);
  });

  test("Incidents is a single sidebar entry that opens management for a manager", async ({
    page,
  }) => {
    await page.goto("/");
    const sidebar = sidebarNav(page);

    // The former separate view / manage entries are merged.
    await expect(
      sidebar.getByRole("link", { name: "Manage incidents" }),
    ).toHaveCount(0);
    await expect(
      sidebar.getByRole("link", { name: "Manage Maintenances" }),
    ).toHaveCount(0);

    await rootLink(page, "Incidents").click();
    await expect(page).toHaveURL(/\/incidents$/, { timeout: 15_000 });
    // The admin can manage, so the merged page shows the management action.
    await expect(
      page.getByRole("button", { name: "Report incident" }).first(),
    ).toBeVisible({ timeout: 15_000 });
    // The root entry stays highlighted on its own page. The active root also
    // lists its children, which can include an "Incidents" entry of its own,
    // so match by the root's landing href and require the FIRST match (the
    // root row precedes its children in the DOM) to be current.
    await expect(
      sidebarNav(page).locator('a[href="/incidents"]').first(),
    ).toHaveAttribute("aria-current", "page");
  });

  test("Problems is its own sidebar entry, not a child of Incidents", async ({
    page,
  }) => {
    await page.goto("/");
    const sidebar = sidebarNav(page);
    await expect(rootLink(page, "Problems")).toBeVisible();
    // It is a root of its own, so expanding Incidents adds no second link to
    // /problems (a child entry would).
    await expandRoot(page, "Incidents");
    await expect(sidebar.locator('a[href="/problems"]')).toHaveCount(1);

    await rootLink(page, "Problems").click();
    await expect(page).toHaveURL(/\/problems$/, { timeout: 15_000 });
    await expect(
      sidebarNav(page).locator('a[href="/problems"]').first(),
    ).toHaveAttribute("aria-current", "page");
  });

  test("an unknown route renders the NotFound page", async ({ page }) => {
    await page.goto("/this-does-not-exist");

    await expect(
      page.getByRole("heading", { name: "Page not found", level: 1 }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole("banner"),
    ).toBeVisible();
  });

  test("the AI chat route renders its shell without crashing (no model configured)", async ({
    page,
  }) => {
    await page.goto("/assistant");

    await expect(
      page.getByRole("heading", { name: "Assistant", level: 1, exact: true }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(
      "This page failed to load",
    );
  });
});
