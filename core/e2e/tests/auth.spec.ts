import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";
import { listOf, listRow } from "./support/lists";

/**
 * Authenticated E2E coverage for the auth ADMIN surface that
 * `profile.spec.ts` / `permissions.spec.ts` do NOT touch.
 *
 * `profile.spec.ts` already covers: the profile page, the change-password
 * flow + validation, the "Auth Strategies" tab listing "Email & password" +
 * the "Reload authentication" control, and logout. `permissions.spec.ts`
 * covers the Access-Denied gate for a non-admin. This file therefore exercises
 * the remaining high-value admin flows on Settings > Teams and access and
 * Settings > Sign-in:
 *  - section tabs Teams / Users / Roles / Applications (Teams and access) and
 *    Sign-in strategies / Registration / MCP server (Sign-in)
 *  - the Applications section: create -> one-time secret dialog -> list -> delete
 *  - the Registration section's controls
 *  - the Teams section (create / edit / delete).
 *
 * The browser is already authenticated as the onboarded admin (storageState
 * from `auth.setup.ts`), so navigating to the auth routes renders the in-app
 * pages directly.
 *
 * Boot-once variant: the backend boots and the DB is reset ONCE, then all
 * specs run in PARALLEL against that single shared DB. The DB is therefore
 * non-empty and shared, so this file is fully data-isolated: every entity it
 * creates (applications/service-accounts, teams) is namespaced with a
 * unique-per-run suffix (`NS`) so parallel specs never collide, and no test
 * asserts on global table state (no empty-state, no global counts). Tests
 * within this file still run serially (the create -> edit -> delete chains).
 *
 * Routes exercised:
 *   /settings/access/<section>   - teams, users, roles, applications
 *   /settings/sign-in/<section>  - strategies, registration, MCP server
 */
test.describe.configure({ mode: "serial" });

// Unique per run so parallel specs sharing one DB never collide on names.
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const APP_NAME = `E2E Service Account-${NS}`;
const APP_DESCRIPTION = "Created by the auth E2E spec";
const TEAM_NAME = `Platform Team-${NS}`;
const TEAM_DESCRIPTION = `Owns the core platform services (${NS})`;
const TEAM_NAME_EDITED = `Platform Squad-${NS}`;

const NAV_TIMEOUT = 30_000;

/** Open Settings > Teams and access and switch to the named section tab. */
async function openSettingsTab(page: Page, tabName: string): Promise<void> {
  await page.goto("/settings/access", { timeout: NAV_TIMEOUT });
  await expect(
    page.getByRole("heading", { name: "Teams and access", level: 1 }),
  ).toBeVisible({ timeout: NAV_TIMEOUT });
  const tab = page.getByRole("tab", { name: tabName });
  await expect(tab).toBeVisible();
  await tab.click();
}

test.describe("auth admin: settings tabs, applications & teams", () => {
  test("auth settings exposes the admin tabs for a platform admin", async ({
    page,
  }) => {
    await page.goto("/settings/access", { timeout: NAV_TIMEOUT });

    await expect(
      page.getByRole("heading", { name: "Teams and access", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    // The admin sees every access-gated section tab.
    for (const name of ["Teams", "Users", "Roles", "Applications"]) {
      await expect(
        page.getByRole("tab", { name, exact: true }),
      ).toBeVisible();
    }

    // Sign-in strategies, registration and the MCP server are their own page.
    await page.goto("/settings/sign-in", { timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("heading", { name: "Sign-in", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    for (const name of ["Sign-in strategies", "Registration", "MCP server"]) {
      await expect(
        page.getByRole("tab", { name, exact: true }),
      ).toBeVisible();
    }
  });

  test("the registration section renders its settings", async ({ page }) => {
    await page.goto("/settings/sign-in/registration", { timeout: NAV_TIMEOUT });

    // The Registration section holds the registration toggle (rendered by
    // DynamicForm from the registration schema) and its Save action. This is
    // the registration-management surface; profile.spec only checks the
    // sign-in method list and a method's setup page, not these controls.
    // The page's one h1 is the settings page ("Sign-in"); the deep link
    // selects the Registration tab, whose panel titles itself at level 2.
    await expect(
      page.getByRole("heading", { name: "Sign-in", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("tab", { name: "Registration", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(
      page.getByRole("heading", { name: "Registration", level: 2 }),
    ).toBeVisible();
    // Nothing to save until something changed; then the one save button says so.
    await expect(
      page.getByRole("button", { name: "No changes" }),
    ).toBeDisabled();
    await page.getByRole("tabpanel").getByRole("switch").first().click();
    await expect(
      page.getByRole("button", { name: "Save changes" }),
    ).toBeEnabled();
  });

  test("creating an application shows the one-time secret then lists it", async ({
    page,
  }) => {
    await openSettingsTab(page, "Applications");

    await page
      .getByRole("button", { name: "New application" })
      .click();

    const createDialog = page.getByRole("dialog");
    await expect(
      createDialog.getByRole("heading", { name: "New application" }),
    ).toBeVisible();

    // The create dialog's labels point at their inputs (htmlFor/id).
    await createDialog.getByLabel("Name").fill(APP_NAME);
    await createDialog.getByLabel("Description").fill(APP_DESCRIPTION);

    // The dialog's submit button is "Create application" (becomes
    // "Creating..." while pending). Scope to the dialog so we don't hit the
    // card's "New application" trigger behind the modal.
    await createDialog
      .getByRole("button", { name: "Create application", exact: true })
      .click();

    // On success the create dialog closes and the one-time SECRET dialog opens,
    // titled with the application name and warning that the secret is shown
    // once. We dismiss it via "Done".
    const secretDialog = page.getByRole("dialog");
    await expect(
      secretDialog.getByRole("heading", {
        name: `Application secret: ${APP_NAME}`,
      }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    // The warning copy uses an em-dash in the source; match the leading,
    // dash-free fragment so the assertion doesn't depend on that glyph.
    await expect(
      secretDialog.getByText("Copy this secret now", { exact: false }),
    ).toBeVisible();

    await secretDialog.getByRole("button", { name: "Done" }).click();

    // No dialog remains; the modal aria-hides the page behind it, so the table
    // is only reachable by role once every dialog is gone.
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // The new application appears in the list. Scope to the desktop `<table>`:
    // the ResponsiveTable also renders a display:none MobileCardList with the
    // same name, so an unscoped getByText would trip strict mode.
    await expect(
      listOf(page).getByText(APP_NAME),
    ).toBeVisible();
  });

  test("deletes the application with confirmation", async ({ page }) => {
    await openSettingsTab(page, "Applications");

    // The application from the previous test is present (scoped to the desktop
    // table to avoid the MobileCardList duplicate).
    const appRow = listRow({ page, text: APP_NAME });
    await expect(appRow).toBeVisible();

    // Delete sits in the row's "More actions" menu (the primary action
    // replaces the secret).
    await appRow.getByRole("button", { name: /^More actions/ }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();

    // The confirmation modal names the action; confirm the delete.
    const confirm = page.getByRole("dialog");
    await expect(
      confirm.getByRole("heading", { name: `Delete ${APP_NAME}?` }),
    ).toBeVisible();
    await confirm.getByRole("button", { name: "Delete application" }).click();

    // Only OUR namespaced application is gone. The shared DB may still hold
    // applications created by other parallel specs, so we never assert a global
    // empty state - just that our own row disappeared.
    await expect(listOf(page).getByText(APP_NAME)).toHaveCount(0, {
      timeout: NAV_TIMEOUT,
    });
  });

  test("creates a team and lists it", async ({ page }) => {
    await page.goto("/settings/access/teams", { timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("heading", { name: "Teams and access", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    await page.getByRole("button", { name: "New team" }).click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "New team" }),
    ).toBeVisible();

    await dialog.getByLabel("Name").fill(TEAM_NAME);
    await dialog.getByLabel("Description").fill(TEAM_DESCRIPTION);
    await dialog.getByRole("button", { name: "Create" }).click();

    await expect(page.getByRole("dialog")).toHaveCount(0, {
      timeout: NAV_TIMEOUT,
    });

    // The team appears in the list. Scope to the desktop table: the
    // MobileCardList duplicates the name in the DOM.
    await expect(
      listOf(page).getByText(TEAM_NAME),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(
      listOf(page).getByText(TEAM_DESCRIPTION),
    ).toBeVisible();
  });

  test("a team created while the list is still loading appears in it", async ({ page }) => {
    // Hold back the first answer, which does not know the team yet.
    const created = Promise.withResolvers<void>();
    let held = false;
    await page.route("**/api/auth/v1/getTeams", async (route) => {
      if (held) return route.continue();
      held = true;
      const response = await route.fetch();
      await created.promise;
      await route.fulfill({ response });
    });
    await page.goto("/settings/access/teams", { timeout: NAV_TIMEOUT });
    const name = `Early bird-${NS}`;
    await page.getByRole("button", { name: "New team" }).click({ timeout: NAV_TIMEOUT });
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name").fill(name);
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(dialog).toBeHidden({ timeout: NAV_TIMEOUT });
    created.resolve();
    await expect(listOf(page).getByText(name, { exact: true })).toBeVisible({
      timeout: NAV_TIMEOUT,
    });
  });

  test("edits a team's name", async ({ page }) => {
    await page.goto("/settings/access/teams", { timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("heading", { name: "Teams and access", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    const teamRow = listRow({ page, text: TEAM_NAME });
    await expect(teamRow).toBeVisible();

    await teamRow
      .getByRole("button", { name: `Edit ${TEAM_NAME}`, exact: true })
      .click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Edit team" }),
    ).toBeVisible();

    const nameField = dialog.getByLabel("Name");
    await expect(nameField).toHaveValue(TEAM_NAME);
    await nameField.fill(TEAM_NAME_EDITED);
    await dialog.getByRole("button", { name: "Save changes" }).click();

    await expect(page.getByRole("dialog")).toHaveCount(0, {
      timeout: NAV_TIMEOUT,
    });
    await expect(
      listOf(page).getByText(TEAM_NAME_EDITED),
    ).toBeVisible();
  });

  test("deletes a team with confirmation", async ({ page }) => {
    await page.goto("/settings/access/teams", { timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("heading", { name: "Teams and access", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    const teamRow = listRow({ page, text: TEAM_NAME_EDITED });
    await expect(teamRow).toBeVisible();

    await teamRow.getByRole("button", { name: /^More actions/ }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();

    const confirm = page.getByRole("dialog");
    await expect(confirm.getByRole("heading", { name: `Delete ${TEAM_NAME_EDITED}?` })).toBeVisible();
    await confirm.getByRole("button", { name: "Delete team" }).click();

    // Only OUR namespaced team is gone. The shared DB may still hold teams
    // created by other parallel specs, so we never assert a global empty state
    // - just that our own (edited) row disappeared.
    await expect(
      listOf(page).getByText(TEAM_NAME_EDITED),
    ).toHaveCount(0, { timeout: NAV_TIMEOUT });
  });
});
