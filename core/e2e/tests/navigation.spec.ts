import type { Page } from "@playwright/test";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Navigation, sidebar & access (cross-cutting).
 *
 * Exercises the authenticated app shell: the left SIDEBAR (`navigation
 * "Main"`) lists the six IA roots (Home, Systems, Monitors, Incidents, Explore,
 * Automations), each with an expand toggle for its children, plus Settings at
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
  sidebarNav(page).getByRole("link", {
    name: new RegExp(String.raw`^${label}(?:\s|$)`),
  });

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
      page.getByRole("heading", { name: "Route not found" }),
    ).toHaveCount(0);
  });

  test("the sidebar lists grouped feature navigation", async ({ page }) => {
    await page.goto("/");

    const sidebar = sidebarNav(page);
    await expect(sidebar).toBeVisible({ timeout: 15_000 });

    // The six IA roots are links directly in the rail.
    for (const name of [
      "Home",
      "Systems",
      "Monitors",
      "Incidents",
      "Explore",
      "Automations",
    ]) {
      await expect(rootLink(page, name)).toBeVisible();
    }

    // Roots other than the active one (Home) collapse their children behind
    // an expand toggle; expanding Monitors reveals its child entries.
    await expect(
      sidebar.getByRole("link", { name: "Health checks", exact: true }),
    ).toHaveCount(0);
    await sidebar
      .getByRole("button", { name: "Expand Monitors", exact: true })
      .click();
    await expect(
      sidebar.getByRole("link", { name: "Health checks", exact: true }),
    ).toBeVisible();

    // Settings sits at the bottom of the sidebar, outside the root list.
    await expect(
      page.getByRole("link", { name: "Settings", exact: true }).first(),
    ).toHaveAttribute("href", "/settings");
  });

  test("the user menu is account-only (logout present, no feature nav)", async ({
    page,
  }) => {
    await page.goto("/");

    await page.getByRole("button", { name: ADMIN_NAME }).click();

    // Account actions live here now.
    await expect(page.getByText("Sign out")).toBeVisible();
    // The old grouped feature nav is gone from the menu (it moved to the
    // sidebar). The menu must NOT render section headers like "Monitors"
    // as menu labels - assert the menu contains no such grouping.
    const menu = page.getByRole("menu");
    await expect(menu.getByText("Monitors")).toHaveCount(0);
  });

  test("the Automations sidebar entry navigates to the automation list", async ({
    page,
  }) => {
    await page.goto("/");
    await rootLink(page, "Automations").click();

    await expect(page).toHaveURL(/\/automations$/, { timeout: 15_000 });
    await expect(
      page.getByRole("heading", { name: "Automations", level: 2 }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Route not found" }),
    ).toHaveCount(0);
  });

  test("the Health checks sidebar entry navigates to the config page", async ({
    page,
  }) => {
    await page.goto("/");
    // Health checks is a child of Monitors: expand the root, then follow it.
    const sidebar = sidebarNav(page);
    await sidebar
      .getByRole("button", { name: "Expand Monitors", exact: true })
      .click();
    await sidebar
      .getByRole("link", { name: "Health checks", exact: true })
      .click();

    await expect(page).toHaveURL(/\/health-checks$/, { timeout: 15_000 });
    await expect(
      page.getByRole("heading", { name: "Health Checks", level: 2 }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Route not found" }),
    ).toHaveCount(0);
  });

  test("the Systems sidebar entry navigates to the catalog page", async ({
    page,
  }) => {
    await page.goto("/");
    await rootLink(page, "Systems").click();

    await expect(page).toHaveURL(/\/systems$/, { timeout: 15_000 });
    await expect(
      page.getByRole("heading", { name: "Systems", level: 2 }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Route not found" }),
    ).toHaveCount(0);
  });

  test("Incidents is a single sidebar entry that opens management for a manager", async ({
    page,
  }) => {
    await page.goto("/");
    const sidebar = sidebarNav(page);

    // The former separate view / manage entries are merged.
    await expect(
      sidebar.getByRole("link", { name: "Manage Incidents" }),
    ).toHaveCount(0);
    await expect(
      sidebar.getByRole("link", { name: "Manage Maintenances" }),
    ).toHaveCount(0);

    await rootLink(page, "Incidents").click();
    await expect(page).toHaveURL(/\/incidents$/, { timeout: 15_000 });
    // The admin can manage, so the merged page shows the management action.
    await expect(
      page.getByRole("button", { name: "Report Incident" }).first(),
    ).toBeVisible({ timeout: 15_000 });
    // The root entry stays highlighted on its own page. (The active root also
    // lists its children, whose first entry is "Incidents" too; the root comes
    // first.)
    await expect(rootLink(page, "Incidents").first()).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  test("an unknown route renders the NotFound page", async ({ page }) => {
    await page.goto("/this-does-not-exist");

    await expect(
      page.getByRole("heading", { name: "Route not found", level: 2 }),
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
      page.getByRole("heading", { name: "Assistant", level: 2, exact: true }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole("heading", { name: "Route not found" }),
    ).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(
      "This page failed to load",
    );
  });
});
