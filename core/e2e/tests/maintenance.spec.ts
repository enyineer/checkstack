import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import { fillDateTime, pickResource } from "./support/pickers";
import { createSystemViaEditor } from "./support/catalog";
import { listRow } from "./support/lists";

/**
 * Data-isolated, boot-once variant of the "Maintenance windows" E2E coverage.
 *
 * The boot-once harness (the boot-once `playwright.config.ts`) boots the backend and
 * resets the DB ONCE, then runs all `data-isolated specs` files in PARALLEL
 * (workers=4) against that single shared backend/DB. The shared DB is therefore
 * NON-EMPTY and concurrently mutated by sibling specs, so this variant:
 *   - NAMESPACES every created entity with a unique-per-run suffix (`-${NS}`),
 *     including the prerequisite catalog system, so parallel specs never collide.
 *   - Asserts ONLY on its own namespaced rows; no global empty-state or global
 *     listing-count assertions (those would race other specs).
 *   - Opens the editor page via the always-present toolbar "Schedule
 *     maintenance" button, never an empty-state-only CTA.
 *
 * Tests within this file still run SERIALLY on one worker (system -> create ->
 * edit -> delete chain). Parallelism is ACROSS spec files.
 *
 * Routes exercised:
 *   /systems?configure=1              - create the prerequisite system
 *   /systems                    - resolve the created system's id from its row link
 *   /maintenance                 - list and delete windows
 *   /maintenance/new             - the full-page editor for a new window
 *   /maintenance/:id/edit        - the full-page editor of one window
  *   /systems/:id/maintenance  - history list (the only UI path into detail)
 *   /maintenance/:id             - detail page (reached by clicking a history row)
 */

test.describe.configure({ mode: "serial" });

/** Unique-per-run namespace so parallel specs sharing the DB never collide. */
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;

const SYSTEM_NAME = `Maintenance Sys-${NS}`;
const WINDOW_TITLE = `DB upgrade-${NS}`;
const WINDOW_TITLE_EDITED = `${WINDOW_TITLE} (edited)`;
const WINDOW_DESCRIPTION = "Rolling restart of the primary database cluster.";

/** systemId resolved from the catalog browse row link; shared across tests. */
let systemId = "";


test.describe("maintenance windows", () => {
  test("creates the prerequisite system via the catalog UI", async ({
    page,
  }) => {
    await page.goto("/systems?configure=1", { waitUntil: "commit" });

    await expect(
      page.getByRole("heading", { name: "Systems", exact: true }),
    ).toBeVisible({ timeout: 30_000 });

    // The full-page "New system" editor; it returns to the management list.
    await createSystemViaEditor({ page, name: SYSTEM_NAME });
  });

  test("resolves the created system's id from the catalog browse row", async ({
    page,
  }) => {
    await page.goto("/systems", { waitUntil: "commit" });

    // Systems live inside collapsible group sections (e.g. the synthetic
    // "Ungrouped" group). The shared DB is non-empty and sibling specs add
    // their own systems, so resolve OUR namespaced system's link directly
    // rather than relying on a group header with a specific system count.
    const systemLink = page
      .getByRole("main")
      .getByRole("link")
      .filter({ hasText: SYSTEM_NAME });

    // The Systems landing is a flat table (worst status first); wait for
    // its rows instead of expanding group sections.
    await expect(
      page.getByRole("main").getByTestId("systems-table-row").first(),
    ).toBeVisible({ timeout: 30_000 });

    await expect(systemLink).toBeVisible({ timeout: 30_000 });

    const href = await systemLink.getAttribute("href");
    expect(href).toBeTruthy();
    const match = href?.match(/\/systems\/(?!config|map)([^/?#]+)/);
    expect(match?.[1]).toBeTruthy();
    systemId = match?.[1] ?? "";
    expect(systemId).not.toBe("");
  });

  test("validates required fields and end-before-start in the editor", async ({
    page,
  }) => {
    await page.goto("/maintenance", { waitUntil: "commit" });

    await expect(
      page.getByRole("heading", { name: "Maintenance", exact: true }),
    ).toBeVisible({ timeout: 30_000 });

    // Open the editor from the always-present toolbar action (the shared DB may
    // be non-empty, so the empty-state CTA may not be present).
    await page.getByRole("button", { name: "Schedule maintenance" }).click();

    await expect(page).toHaveURL(/\/maintenance\/new(\?|$)/);
    const editor = page.locator("#main-content");
    await expect(
      editor.getByRole("heading", { name: "Schedule maintenance", level: 1 }),
    ).toBeVisible({ timeout: 30_000 });
    const save = editor.getByRole("button", {
      name: "Schedule maintenance",
      exact: true,
    });

    // 1. Title required: Save with everything blank lists the blocker (inline
    // and in the save bar's "Fix before saving") instead of saving.
    await save.click();
    await expect(editor.getByText("Enter a title.").first()).toBeVisible();

    // 2. System required: provide a title but pick no system.
    await editor.getByLabel("Title").fill(WINDOW_TITLE);
    await save.click();
    await expect(
      editor.getByText("Choose at least one system.").first(),
    ).toBeVisible();

    // 3. End-before-start: pick the system, then set end earlier than start.
    await pickResource({
      page,
      scope: editor,
      label: "Systems",
      name: SYSTEM_NAME,
    });

    const start = new Date(Date.now() + 60 * 60 * 1000);
    const endBeforeStart = new Date(Date.now() - 60 * 60 * 1000);
    await fillDateTime({ page, label: "Start", date: start });
    await fillDateTime({ page, label: "End", date: endBeforeStart });

    await save.click();
    await expect(
      editor.getByText("Enter an end date after the start date.").first(),
    ).toBeVisible();

    // The editor stays put after a validation failure.
    await expect(page).toHaveURL(/\/maintenance\/new(\?|$)/);

    // The form is dirty (title, system and dates set), so Cancel opens the
    // discard-confirm modal instead of leaving immediately. Confirm the
    // discard (modal title "Discard changes?", confirm button "Discard changes").
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();
    const discard = page.getByRole("dialog", { name: "Discard changes?" });
    await expect(discard).toBeVisible();
    await discard.getByRole("button", { name: "Discard changes" }).click();
    // Back on the list it was opened from.
    await expect(
      page.getByRole("heading", { name: "Maintenance", exact: true }),
    ).toBeVisible({ timeout: 30_000 });
  });

  test("creates a maintenance window and lists it", async ({ page }) => {
    await page.goto("/maintenance", { waitUntil: "commit" });

    await expect(
      page.getByRole("heading", { name: "Maintenance", exact: true }),
    ).toBeVisible({ timeout: 30_000 });

    await page.getByRole("button", { name: "Schedule maintenance" }).click();

    const editor = page.locator("#main-content");
    await expect(
      editor.getByRole("heading", { name: "Schedule maintenance", level: 1 }),
    ).toBeVisible({ timeout: 30_000 });

    await editor.getByLabel("Title").fill(WINDOW_TITLE);
    await editor.getByLabel("Description").fill(WINDOW_DESCRIPTION);
    await pickResource({
      page,
      scope: editor,
      label: "Systems",
      name: SYSTEM_NAME,
    });

    const start = new Date(Date.now() + 60 * 60 * 1000);
    const end = new Date(Date.now() + 2 * 60 * 60 * 1000);
    await fillDateTime({ page, label: "Start", date: start });
    await fillDateTime({ page, label: "End", date: end });

    // The window preview names the picked window in words.
    await expect(editor.getByTestId("maintenance-window-preview")).toContainText(
      "(1 hour)",
    );

    await editor
      .getByRole("button", { name: "Schedule maintenance", exact: true })
      .click();

    // The new window opens on its own page, with no "Discard changes?"
    // prompt in the way (UX re-check N2).
    await expect(page).toHaveURL(/\/maintenance\/[^/]+(\?|$)/, {
      timeout: 30_000,
    });
    await expect(
      page.getByRole("heading", { name: WINDOW_TITLE }),
    ).toBeVisible();
    await expect(
      page.getByRole("dialog", { name: "Discard changes?" }),
    ).toHaveCount(0);

    // The new window shows in the list with its title and system. A window that
    // crosses midnight is long enough to push the systems off a narrower list.
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto("/maintenance", { timeout: 30_000 });
    const row = listRow({ page, text: WINDOW_TITLE });
    await expect(row).toBeVisible();
    await expect(row).toContainText(SYSTEM_NAME);
    await expect(row.getByText("Scheduled")).toBeVisible();
  });

  test("opens the detail page from the system history", async ({ page }) => {
    expect(systemId).not.toBe("");

    await page.goto(`/systems/${systemId}/incidents?kind=maintenance`, {
      waitUntil: "commit",
    });

    // The per-system history is the Maintenance section of the system
    // hub's Incidents tab now.
    await expect(page.getByTestId("system-maintenance-section")).toBeVisible({
      timeout: 30_000,
    });

    const row = listRow({ page, text: WINDOW_TITLE });
    await expect(row).toBeVisible();
    await row.click();

    // Lands on the detail page for this maintenance window.
    await expect(page).toHaveURL(/\/maintenance\/[^/]+(\?|$)/);
    await expect(
      page.getByRole("heading", { name: WINDOW_TITLE }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Summary" }),
    ).toBeVisible();
    await expect(page.getByText(WINDOW_DESCRIPTION)).toBeVisible();
    // The affected system is rendered as a clickable badge (scoped to the page
    // body: the sidebar's Recent list also names the visited system).
    await expect(
      page.locator("#main-content").getByText(SYSTEM_NAME, { exact: true }),
    ).toBeVisible();
  });

  test("edits an existing maintenance window", async ({ page }) => {
    await page.goto("/maintenance", { waitUntil: "commit" });

    await expect(
      page.getByRole("heading", { name: "Maintenance", exact: true }),
    ).toBeVisible({ timeout: 30_000 });

    const row = listRow({ page, text: WINDOW_TITLE });
    await expect(row).toBeVisible();
    // Click the edit action by name: the row also has select and Follow buttons.
    await row.getByRole("button", { name: `Edit ${WINDOW_TITLE}` }).click();

    await expect(page).toHaveURL(/\/maintenance\/[^/]+\/edit(\?|$)/);
    const editor = page.locator("#main-content");
    await expect(
      editor.getByRole("heading", { name: WINDOW_TITLE, level: 1 }),
    ).toBeVisible({ timeout: 30_000 });

    const titleInput = editor.getByLabel("Title");
    await expect(titleInput).toHaveValue(WINDOW_TITLE);
    await titleInput.fill(WINDOW_TITLE_EDITED);

    await editor
      .getByRole("button", { name: "Save changes", exact: true })
      .click();

    // Saving opens the window's page, which offers Edit again.
    await expect(
      page.getByRole("heading", { name: WINDOW_TITLE_EDITED }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.locator("#main-content").getByRole("link", { name: "Edit", exact: true }),
    ).toBeVisible();

    await page.goto("/maintenance", { waitUntil: "commit" });
    await expect(
      listRow({ page, text: WINDOW_TITLE_EDITED }),
    ).toBeVisible({ timeout: 30_000 });
  });

  test("deletes a maintenance window with confirmation", async ({ page }) => {
    await page.goto("/maintenance", { waitUntil: "commit" });

    await expect(
      page.getByRole("heading", { name: "Maintenance", exact: true }),
    ).toBeVisible({ timeout: 30_000 });

    const row = listRow({ page, text: WINDOW_TITLE_EDITED });
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: /^More actions/ }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();

    const confirm = page.getByRole("dialog", {
      name: `Delete ${WINDOW_TITLE_EDITED}?`,
    });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Delete" }).click();

    // Scoped assertion: only OUR namespaced window is gone. The shared DB stays
    // non-empty (sibling specs), so we do NOT assert a global empty state.
    await expect(
      listRow({ page, text: WINDOW_TITLE_EDITED }),
    ).toBeHidden({ timeout: 30_000 });
  });
});
