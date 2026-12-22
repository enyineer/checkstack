import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Health checks config CRUD + history. Drives the authenticated admin through
 * the real UI.
 *
 * Boot-once variant: the backend boots and the DB is reset ONCE, then all
 * specs run in PARALLEL against that single shared DB. The DB is therefore
 * non-empty and shared, so this file is fully data-isolated: every entity it
 * creates is namespaced with a unique-per-run suffix (`NS`) so parallel specs
 * never collide, and no test asserts on global table state (no empty-state, no
 * global counts). Tests within this file still run serially (the create -> edit
 * -> delete chain).
 *
 * Routes (SPA): /health-checks (list), /health-checks/new and
 * /health-checks/:id (the one-page editor), /health-checks/runs.
 *
 * The "Website or API" type adds an HTTP request item that needs a URL. The
 * create tests remove that item, so a check is valid to save with just a Name
 * and nothing depends on the request form's field widgets.
 */
test.describe.configure({ mode: "serial" });

const NAV_TIMEOUT = 30_000;

// Unique per run so parallel specs sharing one DB never collide.
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;

test.describe("health checks", () => {
  const checkName = `E2E HTTP Check-${NS}`;

  test("type chips and More types list the available check types", async ({
    page,
  }) => {
    await page.goto("/health-checks/new", { timeout: NAV_TIMEOUT });

    await expect(
      page.getByRole("heading", { name: "New health check", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    const types = page.getByRole("radiogroup", { name: "Check type" });
    await expect(
      types.getByRole("radio", { name: /Website or API/ }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    // "More types" lists every type, grouped and searchable.
    await page.getByRole("button", { name: "More types" }).click();
    const search = page.getByPlaceholder("Search check types");
    await expect(search).toBeVisible();
    await search.fill("DNS");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: /DNS/ }).or(dialog.getByRole("radio", { name: /DNS/ })).first()).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Website or API/ })).toBeHidden();
  });

  test("Save explains what to fix instead of being disabled", async ({
    page,
  }) => {
    await page.goto("/health-checks/new", { timeout: NAV_TIMEOUT });
    await page
      .getByRole("radio", { name: /Website or API/ })
      .click({ timeout: NAV_TIMEOUT });
    await page.getByRole("button", { name: /^Remove / }).click();

    // No target, no name: Save stays enabled and lists the blocker on press.
    const saveButton = page.getByRole("button", { name: "Save without running" });
    await expect(saveButton).toBeEnabled();
    await saveButton.click();
    await expect(page.getByRole("button", { name: "Enter a name" })).toBeVisible();

    // Typing a name clears the blocker.
    await page.getByLabel("Name").fill(checkName);
    await expect(page.getByRole("button", { name: "Enter a name" })).toBeHidden();
  });

  test("creating a check saves it and opens it in the editor", async ({
    page,
  }) => {
    await page.goto("/health-checks/new", { timeout: NAV_TIMEOUT });
    await page
      .getByRole("radio", { name: /Website or API/ })
      .click({ timeout: NAV_TIMEOUT });
    await page.getByRole("button", { name: /^Remove / }).click();
    await page.getByLabel("Name").fill(checkName);

    await page.getByRole("button", { name: "Save without running" }).click();

    // Create hands over to the edit route of the new check.
    await expect(page).toHaveURL(/\/health-checks\/[0-9a-f-]{36}$/, {
      timeout: NAV_TIMEOUT,
    });
    await expect(
      page.getByRole("heading", { name: checkName, level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    // Scoped to OUR namespaced check; the shared DB may hold rows from other
    // parallel specs, so we never assert global counts or the empty state.
    await page.goto("/health-checks", { timeout: NAV_TIMEOUT });
    const row = page.getByRole("row", { name: new RegExp(checkName) });
    await expect(row).toBeVisible({ timeout: NAV_TIMEOUT });
    // The Type column names the check type as the picker does.
    await expect(row.getByText("Website or API", { exact: true })).toBeVisible();
  });

  test("opening the editor seeds the saved values", async ({ page }) => {
    await page.goto("/health-checks", { timeout: NAV_TIMEOUT });

    const row = page.getByRole("row", { name: new RegExp(checkName) });
    await expect(row).toBeVisible({ timeout: NAV_TIMEOUT });

    // Edit button carries the title "Edit configuration".
    await row.getByRole("button", { name: "Edit configuration" }).click();

    // The editor's title is the check's name; the type is the subtitle.
    await expect(
      page.getByRole("heading", { name: checkName, level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    // Form is seeded from the saved configuration.
    await expect(page.getByLabel("Name")).toHaveValue(checkName);
  });

  test("runs tab renders its run feed for a global manager", async ({
    page,
  }) => {
    // Regression guard for the manage-or-team-grant history model: the
    // global History feed (`getDetailedHistory`) is authorized in the HANDLER
    // (global `configuration.manage` → full feed), so this drives the real
    // authorization path, not just the route guard. The admin holds the
    // wildcard rule, so the page must open on its Runs tab (runs may
    // legitimately be empty - the created check may not have fired yet).
    await page.goto("/health-checks/runs", { timeout: NAV_TIMEOUT });

    await expect(page.getByRole("tab", { name: "Runs" })).toHaveAttribute(
      "aria-selected",
      "true",
      { timeout: NAV_TIMEOUT },
    );
    // Must NOT be the Access-Denied gate or the catch-all 404.
    await expect(page.locator("body")).not.toContainText("Access denied");
    await expect(page.locator("body")).not.toContainText("Page not found");
  });

  test("deleting a check requires confirmation and removes it from the list", async ({
    page,
  }) => {
    await page.goto("/health-checks", { timeout: NAV_TIMEOUT });

    const row = page.getByRole("row", { name: new RegExp(checkName) });
    await expect(row).toBeVisible({ timeout: NAV_TIMEOUT });

    // Delete sits in the row's "More actions" menu.
    await row.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();

    // ConfirmationModal copy: names the check and what stops.
    await expect(
      page.getByRole("heading", { name: `Delete "${checkName}"?` }),
    ).toBeVisible();
    await expect(
      page.getByText(/Its past runs are deleted too\. This cannot be undone\./),
    ).toBeVisible();

    await page.getByRole("button", { name: "Delete", exact: true }).click();

    // The specific namespaced row is gone. Scoped to our own check only — the
    // shared DB may still hold rows created by other parallel specs, so we never
    // assert a global empty state.
    await expect(row).toBeHidden({ timeout: NAV_TIMEOUT });
  });
});
