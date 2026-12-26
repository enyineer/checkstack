import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";
import { listOf, listRow } from "./support/lists";

/**
 * Systems & Catalog E2E. Drives the real authenticated app (admin session via
 * storageState) against a shared, non-empty database.
 *
 * Boot-once variant: the backend boots and the DB is reset ONCE, then all specs
 * run in PARALLEL against that single shared DB. The DB is therefore non-empty
 * and shared, so this file is fully data-isolated: every entity it creates is
 * namespaced with a unique-per-run suffix (`NS`) so parallel specs never
 * collide, and no test asserts on global table state (no empty-state, no global
 * counts - every assertion is scoped to this file's own namespaced data). Tests
 * within this file still run serially (the create -> edit -> delete chain).
 *
 * Routes (plugin-prefixed): /systems (browse), /systems?configure=1 (manage),
 * /systems/new (the full-page "New system" editor), /systems/:systemId
 * (detail; its Settings tab is where a system is edited).
 */
test.describe.configure({ mode: "serial" });

// Unique per run so parallel specs sharing one DB never collide. Only the
// numeric/hex suffix is appended so any slug derived from a name stays
// URL-safe (no spaces in the suffix).
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SYSTEM_NAME = `Payments API ${NS}`;
const SYSTEM_DESCRIPTION = `Handles all customer payment processing -${NS}`;
const SYSTEM_NAME_UPDATED = `Payments Gateway ${NS}`;
const GROUP_NAME = `Payment Flow ${NS}`;

const NAV_TIMEOUT = 30_000;

/**
 * Browse groups systems into collapsible sections (including a synthetic
 * "Ungrouped" section). When a health source reports every member healthy the
 * section starts COLLAPSED, so its system rows are unmounted and the row links
 * are absent from the DOM. Expand every currently-collapsed section so the row
 * links become visible/clickable. Each section header is a
 * `<button aria-expanded>`; clicking a collapsed one opens it. We loop because
 * expanding one can reflow the set of remaining collapsed buttons.
 */
async function expandBrowseSections(page: Page): Promise<void> {
  // The Systems landing is a flat table now (worst status first); there are
  // no collapsible group sections to open. Wait for the rows to render.
  await expect(
    page.getByRole("main").getByTestId("systems-table-row").first(),
  ).toBeVisible({ timeout: NAV_TIMEOUT });
}

test.describe("Systems & Catalog", () => {
  test("creating a system requires a name", async ({ page }) => {
    await page.goto("/systems?configure=1", { timeout: NAV_TIMEOUT });

    await page.getByRole("link", { name: "New system", exact: true }).click();

    // The full-page editor (no dialog).
    await expect(page).toHaveURL(/\/systems\/new$/, { timeout: NAV_TIMEOUT });
    const editor = page.getByRole("main");
    await expect(
      editor.getByRole("heading", { name: "New system" }),
    ).toBeVisible();

    // One error model: saving without a name stays on the page and shows the
    // name error inline under the field (nothing is saved).
    const submit = editor.getByRole("button", { name: "Create system" });
    const nameField = editor.locator("#system-name");

    // Filling only the description is not enough: the name is required.
    await editor
      .getByPlaceholder("Describe what this system does...")
      .fill(SYSTEM_DESCRIPTION);
    await submit.click();
    await expect(editor.locator("#system-name-error")).toHaveText("Enter a name.");
    await expect(nameField).toHaveAttribute("aria-invalid", "true");
    await expect(nameField).toBeFocused();
    await expect(page).toHaveURL(/\/systems\/new$/);

    // Typing a name clears the error (the save bar's blocker goes too).
    await nameField.fill(SYSTEM_NAME);
    await expect(editor.getByText("Enter a name.")).toHaveCount(0);
    await expect(nameField).not.toHaveAttribute("aria-invalid", "true");

    // Leave without saving (confirming the discard) so the next test owns
    // the create.
    await editor.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Discard changes" }).click();
    await expect(page).toHaveURL(/\/systems\?configure=1$/, { timeout: NAV_TIMEOUT });
  });

  test("creating a system adds it to management and browse", async ({
    page,
  }) => {
    await page.goto("/systems?configure=1", { timeout: NAV_TIMEOUT });

    await page.getByRole("link", { name: "New system", exact: true }).click();

    const editor = page.getByRole("main");
    await editor.locator("#system-name").fill(SYSTEM_NAME);
    await editor
      .getByPlaceholder("Describe what this system does...")
      .fill(SYSTEM_DESCRIPTION);
    await editor.getByRole("button", { name: "Create system" }).click();

    // Saving returns to the management list, with the "add a health check"
    // next step for the new system.
    await expect(page).toHaveURL(/\/systems\?configure=1&created=/, {
      timeout: NAV_TIMEOUT,
    });
    // `exact`: every system row also has an "New health check for <name>" link.
    await expect(
      page.getByRole("link", { name: "New health check", exact: true }),
    ).toBeVisible();

    // The new system appears in the management systems list. Scope to the
    // desktop `<table>`: the ResponsiveTable also renders a display:none
    // MobileCardList with the same name/description, so an unscoped getByText
    // would match both DOM nodes and trip Playwright strict mode.
    const managementTable = listOf(page);
    await expect(managementTable.getByText(SYSTEM_NAME)).toBeVisible();
    await expect(managementTable.getByText(SYSTEM_DESCRIPTION)).toBeVisible();

    // ...and in the public browse view. The system lives inside a
    // (default-collapsed, all-healthy) section, so expand it to reveal the row
    // link. The shared DB may hold other specs' systems, so we assert only that
    // OUR namespaced row link is browsable - never a global empty/count state.
    await page.goto("/systems", { timeout: NAV_TIMEOUT });
    await expandBrowseSections(page);
    await expect(
      page.locator("#main-content").getByRole("link", { name: SYSTEM_NAME, exact: true }),
    ).toBeVisible();
  });

  // Regression guard: the catalog backend now rejects duplicate system names
  // (createSystem in core/catalog-backend/src/router.ts throws CONFLICT via
  // entityService.getSystemByName). A second create with an existing name must
  // be refused with an error and must not add a second row.
  test("rejects a duplicate system name", async ({ page }) => {
    await page.goto("/systems?configure=1", { timeout: NAV_TIMEOUT });

    // The first system must already be present from the previous test. Scope to
    // the desktop `<table>`: the ResponsiveTable's display:none MobileCardList
    // holds a duplicate of the name, which would otherwise trip strict mode.
    const managementTable = listOf(page);
    await expect(managementTable.getByText(SYSTEM_NAME)).toBeVisible();

    await page.getByRole("link", { name: "New system", exact: true }).click();
    const editor = page.getByRole("main");
    await editor.locator("#system-name").fill(SYSTEM_NAME);
    await editor
      .getByPlaceholder("Describe what this system does...")
      .fill(`Second system, same name -${NS}`);
    await editor.getByRole("button", { name: "Create system" }).click();

    // The backend rejects the duplicate (CONFLICT) and the reason is shown in
    // the save bar; the editor stays open so the user can fix the name.
    await expect(
      page.getByText(/already exists/i).first(),
    ).toBeVisible({ timeout: 8000 });
    await expect(page).toHaveURL(/\/systems\/new$/);

    // Leave the editor (discarding the draft), then assert no second row.
    await editor.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Discard changes" }).click();
    await expect(page).toHaveURL(/\/systems\?configure=1$/, { timeout: NAV_TIMEOUT });

    // No second row was added - exactly one system carries THIS namespaced name
    // (counted in the desktop table, which renders one node per system). Scoped
    // to our own name only, so it holds regardless of other specs' rows.
    await expect(managementTable.getByText(SYSTEM_NAME)).toHaveCount(1);
  });

  test("opens the system detail page from browse", async ({ page }) => {
    await page.goto("/systems", { timeout: NAV_TIMEOUT });

    // Reveal the (default-collapsed, all-healthy) section holding the system,
    // then CLICK the row. This is the regression guard for the browse
    // re-render/remount loop: previously the health slot re-reported on every
    // render, remounting rows continuously so a click hit a detached element
    // ("element is not stable"). With the consumer-side equality guard the row
    // is stable and the click navigates cleanly.
    await expandBrowseSections(page);
    const detailLink = page.locator("#main-content").getByRole("link", { name: SYSTEM_NAME, exact: true });
    await expect(detailLink).toBeVisible();
    await expect(detailLink).toHaveAttribute("href", /^\/systems\/(?!config|map)/);
    await detailLink.click();
    await expect(page).toHaveURL(/\/systems\/(?!config|map)/, {
      timeout: NAV_TIMEOUT,
    });

    // PageLayout renders the system name as the page heading.
    await expect(
      page.getByRole("heading", { name: SYSTEM_NAME }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(page).toHaveURL(/\/systems\/(?!config|map)/);

    // The hub's Settings tab carries the "About" section with the
    // description. Target the heading by role: a plain getByText("About")
    // also substring-matches the AI-memory prose ("...saved about this
    // system").
    await page.getByRole("tab", { name: "Settings" }).click();
    await expect(
      page.getByRole("heading", { name: "About" }),
    ).toBeVisible();
    await expect(page.getByText(SYSTEM_DESCRIPTION)).toBeVisible();
  });

  test("edits a system name", async ({ page }) => {
    await page.goto("/systems?configure=1", { timeout: NAV_TIMEOUT });

    // Each system row exposes an aria-labeled edit button.
    await page
      .getByRole("button", { name: `Edit ${SYSTEM_NAME}` })
      .click();

    // "Edit" opens the system's Settings tab: the one place a system is
    // edited. About saves with the sticky save bar's one Save.
    await expect(page).toHaveURL(/\/systems\/[^/]+\/settings$/, {
      timeout: NAV_TIMEOUT,
    });
    const nameField = page.locator("#system-name");
    await expect(nameField).toHaveValue(SYSTEM_NAME, { timeout: NAV_TIMEOUT });
    await nameField.fill(SYSTEM_NAME_UPDATED);
    await page.getByRole("button", { name: "Save changes" }).click();
    // Wait for the save to land before leaving: while it is in flight the
    // button reads "Saving...", so "Save changes" being gone proves nothing and
    // navigating away would cancel the request.
    await expect(page.getByText("Changes saved.").first()).toBeVisible({
      timeout: NAV_TIMEOUT,
    });

    await page.goto("/systems?configure=1", { timeout: NAV_TIMEOUT });
    // Scope to the desktop table: the ResponsiveTable's display:none
    // MobileCardList renders the same name, which would trip strict mode.
    // Longer timeout: under parallel load the list refetch after Save can take
    // a beat longer than the default expect timeout.
    await expect(
      listOf(page).getByText(SYSTEM_NAME_UPDATED),
    ).toBeVisible({ timeout: 15_000 });
  });

  test("creates a group and views it", async ({ page }) => {
    await page.goto("/systems?configure=1", { timeout: NAV_TIMEOUT });

    await page.goto("/systems/groups");
    await page.getByRole("button", { name: "New group" }).click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "New group" }),
    ).toBeVisible();

    // The group name is required: submitting without one keeps the dialog
    // open with the error inline under the field.
    const submit = dialog.getByRole("button", { name: "Create group" });
    const nameField = dialog.getByLabel("Name");
    await submit.click();
    await expect(dialog.getByText("Enter a name.")).toBeVisible();
    await expect(nameField).toHaveAttribute("aria-invalid", "true");
    await nameField.fill(GROUP_NAME);
    await expect(dialog.getByText("Enter a name.")).toBeHidden();
    await submit.click();

    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Our new group is listed. Scope the name to the desktop table (the
    // MobileCardList duplicates it in the DOM) and to our namespaced name only -
    // the shared DB may hold other groups, so we never assert global state.
    await expect(listOf(page).getByText(GROUP_NAME)).toBeVisible();
  });

  test("assigns a system to a group via the Groups-tab picker", async ({
    page,
  }) => {
    // Guards the regression where the assign popover, rendered inside the table's
    // overflow-auto wrapper, was clipped and unclickable. The picker is portaled
    // now, so the option is clickable and the chip lands.
    await page.goto("/systems?configure=1", { timeout: NAV_TIMEOUT });
    await page.goto("/systems/groups");

    await page
      .getByRole("button", { name: `Add a system to ${GROUP_NAME}` })
      .click();
    // The portaled option (the renamed system from the earlier edit test).
    await page.getByRole("option", { name: SYSTEM_NAME_UPDATED }).click();

    // The system now appears as a removable member chip on the group row.
    await expect(
      page.getByRole("button", {
        name: `Remove ${SYSTEM_NAME_UPDATED} from ${GROUP_NAME}`,
      }),
    ).toBeVisible();
  });

  test("creates an environment and attaches a system to it", async ({
    page,
  }) => {
    const ENV_NAME = `Production ${NS}`;
    await page.goto("/systems?configure=1", { timeout: NAV_TIMEOUT });

    // Create an environment on the Environments tab.
    await page.goto("/systems/environments");
    await page.getByRole("button", { name: "New environment" }).click();
    // The full-page environment editor.
    const editor = page.getByRole("main");
    await expect(
      editor.getByRole("heading", { name: "New environment" }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await editor.locator("#environment-name").fill(ENV_NAME);
    await editor.getByRole("button", { name: "Create environment" }).click();
    await expect(page).toHaveURL(/\/systems\/environments$/, { timeout: NAV_TIMEOUT });
    // Scope to the desktop table (the MobileCardList duplicates the name).
    await expect(listOf(page).getByText(ENV_NAME)).toBeVisible();

    // Attach the system to it from the configure-mode systems table's
    // Environment picker.
    await page.goto("/systems?configure=1", { timeout: NAV_TIMEOUT });
    await page
      .getByRole("button", {
        name: `Attach ${SYSTEM_NAME_UPDATED} to an environment`,
      })
      .click();
    await page.getByRole("option", { name: ENV_NAME }).click();

    // The environment chip lands on the system row...
    await expect(
      page.getByRole("button", {
        name: `Remove ${SYSTEM_NAME_UPDATED} from ${ENV_NAME}`,
      }),
    ).toBeVisible();

    // ...and the system shows as a member on the Environments tab. Members
    // collapse into a "N systems" count pill (MembershipChips) whose names live
    // in a popover, so open the env row's pill to reveal the member name. Scope
    // to the desktop table (the MobileCardList duplicates the row).
    await page.goto("/systems/environments");
    const envRow = listRow({ page, text: ENV_NAME });
    await envRow
      .getByRole("button", { name: /systems?, show list$/ })
      .click();
    // Scope to the popover: the sidebar's Recent list may repeat the name.
    await expect(
      page.getByRole("dialog").getByText(SYSTEM_NAME_UPDATED),
    ).toBeVisible();
  });

  test("filtered browse shows a no-matches state with clear-filters", async ({
    page,
  }) => {
    await page.goto("/systems", { timeout: NAV_TIMEOUT });

    // The system must be browsable before we filter it out (expand the
    // default-collapsed, all-healthy section to surface its row).
    await expandBrowseSections(page);
    // `.last()`: the sidebar's Recent list may repeat the name before the row.
    await expect(
      page.getByRole("link", { name: SYSTEM_NAME_UPDATED }).last(),
    ).toBeVisible();

    // Search for a namespaced string guaranteed not to match ANY system in the
    // shared DB (the `zzz-${NS}` token belongs to no entity here or elsewhere),
    // so the no-matches state is reliable regardless of other specs' data.
    await page
      .getByRole("searchbox", { name: "Search systems and groups" })
      .fill(`zzz-no-such-system-${NS}`);

    // The filtered-empty state appears with a clear-filters affordance.
    await expect(
      page.getByText("No systems match", { exact: true }),
    ).toBeVisible();
    // The search box has its own X with the same name.
    const clear = page.getByRole("button", { name: "Clear search" }).filter({ hasText: "Clear search" });
    await expect(clear).toBeVisible();

    // Clearing filters restores the system. The all-healthy section collapses
    // back to its default once the search auto-expand no longer applies, so
    // re-expand before asserting the row link is browsable again.
    await clear.click();
    await expect(
      page.getByText("No systems match", { exact: true }),
    ).toHaveCount(0);
    await expandBrowseSections(page);
    // `.last()`: the sidebar's Recent list may repeat the name before the row.
    await expect(
      page.getByRole("link", { name: SYSTEM_NAME_UPDATED }).last(),
    ).toBeVisible();
  });

  test("deletes a system with confirmation", async ({ page }) => {
    await page.goto("/systems?configure=1", { timeout: NAV_TIMEOUT });

    // Scope to the desktop table (the MobileCardList duplicates the name).
    await expect(
      listOf(page).getByText(SYSTEM_NAME_UPDATED),
    ).toBeVisible();

    await page
      .getByRole("button", { name: `More actions for ${SYSTEM_NAME_UPDATED}` })
      .click();
    await page.getByRole("menuitem", { name: "Delete" }).click();

    // The confirmation modal names the system being deleted.
    const confirm = page.getByRole("dialog");
    await expect(
      confirm.getByRole("heading", { name: `Delete ${SYSTEM_NAME_UPDATED}?` }),
    ).toBeVisible();

    await confirm.getByRole("button", { name: "Delete" }).click();

    // OUR namespaced system is gone. Scoped to our own system only - the shared
    // DB may still hold rows created by other parallel specs, so we never assert
    // a global empty state.
    await expect(
      listOf(page).getByText(SYSTEM_NAME_UPDATED),
    ).toHaveCount(0);
  });
});
