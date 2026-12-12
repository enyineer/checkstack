import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";
import { pickResource } from "./support/pickers";

/**
 * Authenticated E2E for the Incidents area.
 *
 * Boot-once variant: the backend boots and the DB is reset ONCE, then specs run
 * in PARALLEL against that single shared, non-empty DB. This file is fully
 * data-isolated: every entity it creates (its prerequisite catalog system, the
 * incident title and description) is namespaced with a unique-per-run suffix
 * (`NS`) so parallel specs never collide, and no test asserts on global table
 * state (no empty-state, no global counts). Tests within this file still run
 * serially because they form one create -> resolve chain, seeding their own
 * prerequisites (a catalog system) through the UI before exercising incidents:
 *
 * - creating an incident without a system selected is validated
 * - create a system, then create an incident against it
 * - open the incident detail page via the system history
 * - change status to resolved and see it reflected in the UI
 * - resolved incident hidden by default, shown via "Show resolved" (scoped to
 *   OUR namespaced incident only)
 *
 * Selectors are derived from the real component source (IncidentConfigPage,
 * IncidentEditor, IncidentDetailPage, SystemIncidentHistoryPage, CatalogConfigPage,
 * SystemEditor) - no invented strings.
 */
test.describe.configure({ mode: "serial" });

// Unique per run so parallel specs sharing one DB never collide on names.
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SYSTEM_NAME = `Incident E2E System-${NS}`;
const INCIDENT_TITLE = `Checkout outage-${NS}`;
const INCIDENT_DESCRIPTION = `Users cannot complete checkout (-${NS}).`;

const NAV_TIMEOUT = 30_000;

/**
 * The catalog browse view groups systems into collapsible sections (incl. a
 * synthetic "Ungrouped" one). When a health source reports every member
 * healthy the section collapses, unmounting its row links. Expand every
 * collapsed section so the system row link becomes available. Each section
 * header is a `<button aria-expanded>` whose accessible name ends with the
 * member count ("… 1 system" / "… N systems"). Mirrors catalog.spec.ts.
 */
async function expandBrowseSections(page: Page): Promise<void> {
  // The Systems landing is a flat table now (worst status first); there are
  // no collapsible group sections to open. Wait for the rows to render.
  await expect(
    page.getByRole("main").getByTestId("systems-table-row").first(),
  ).toBeVisible();
}

/**
 * Resolve the incident-history URL for the seeded system without clicking the
 * catalog browse rows: that view re-renders continuously from the background
 * health slot, detaching freshly-mounted links mid-click. Reading the row's
 * detail href (a stable attribute read) and navigating to it is robust, then
 * the hub's Incidents tab lists the history.
 */
async function gotoSystemIncidentHistory(page: Page): Promise<void> {
  await page.goto("/systems", { timeout: NAV_TIMEOUT });
  await expandBrowseSections(page);

  // Scoped to the page body: the sidebar's "Recent" list also links the
  // system once it was visited (its status icon's name is not always part of
  // the link name yet, so `exact` alone cannot tell them apart).
  const detailLink = page.locator("#main-content").getByRole("link", { name: SYSTEM_NAME, exact: true });
  await expect(detailLink).toBeVisible({ timeout: NAV_TIMEOUT });
  const href = await detailLink.getAttribute("href");
  expect(href).toMatch(/^\/systems\/(?!config|map)/);
  await page.goto(href ?? "", { timeout: NAV_TIMEOUT });

  await expect(
    page.getByRole("heading", { name: SYSTEM_NAME }),
  ).toBeVisible({ timeout: NAV_TIMEOUT });

  // The system hub's Incidents tab lists the system's incident history.
  await page.goto(`${href}/incidents`, { timeout: NAV_TIMEOUT });
  await expect(page.getByTestId("system-incidents-tab")).toBeVisible({
    timeout: NAV_TIMEOUT,
  });
}

test.describe("incidents", () => {
  test("validates that an incident requires at least one system", async ({
    page,
  }) => {
    await page.goto("/incidents", { timeout: NAV_TIMEOUT });

    await page.getByRole("button", { name: "Report incident", exact: true }).click();

    // The create dialog opens.
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Report incident" }),
    ).toBeVisible();

    // Provide a title but select NO system, then attempt to create. (We do not
    // assert the affected-systems list is empty: the shared DB may already hold
    // systems created by other parallel specs. The validation under test fires
    // purely from having zero systems *selected*, independent of how many
    // exist.)
    await dialog.getByLabel("Title").fill(`Premature incident-${NS}`);
    await dialog.getByRole("button", { name: "Report incident" }).click();

    // Validation now surfaces as an inline error and the dialog stays open.
    await expect(
      page.getByText("At least one system must be selected"),
    ).toBeVisible();
    await expect(
      dialog.getByRole("heading", { name: "Report incident" }),
    ).toBeVisible();

    // The form is dirty (title filled), so Cancel opens the discard-confirm
    // modal instead of closing immediately. Confirm the discard, then the
    // editor dialog closes. Scope to the discard modal (title "Discard
    // changes?", confirm button "Discard") to avoid the two-dialog strict-mode
    // ambiguity while both are mounted.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    const discard = page.getByRole("dialog", { name: "Discard changes?" });
    await expect(discard).toBeVisible();
    await discard.getByRole("button", { name: "Discard" }).click();
    await expect(
      page.getByRole("dialog", { name: "Report incident" }),
    ).toBeHidden();
  });

  test("creates a system via the catalog so incidents can target it", async ({
    page,
  }) => {
    await page.goto("/systems?configure=1", { timeout: NAV_TIMEOUT });

    await expect(
      page.getByRole("heading", { name: "Systems", exact: true }),
    ).toBeVisible();

    // The page header's "Add system" is the one create entry point.
    await page.getByRole("link", { name: "Add system", exact: true }).click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Add system" }),
    ).toBeVisible();

    await dialog.getByLabel("Name").fill(SYSTEM_NAME);
    await dialog.getByRole("button", { name: "Add system" }).click();

    await expect(dialog).toBeHidden();
    // The new system appears in the management list. Scope to the desktop table:
    // the ResponsiveTable's display:none MobileCardList duplicates the name.
    await expect(page.getByRole("table").getByText(SYSTEM_NAME)).toBeVisible();
  });

  test("creates an incident against the system", async ({ page }) => {
    await page.goto("/incidents", { timeout: NAV_TIMEOUT });

    await page.getByRole("button", { name: "Report incident", exact: true }).click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Report incident" }),
    ).toBeVisible();

    await dialog.getByLabel("Title").fill(INCIDENT_TITLE);
    await dialog.getByLabel("Description").fill(INCIDENT_DESCRIPTION);

    // Select the system we created by searching the picker for it.
    await pickResource({
      page,
      scope: dialog,
      label: "Affected systems",
      name: SYSTEM_NAME,
    });

    await dialog.getByRole("button", { name: "Report incident" }).click();
    await expect(dialog).toBeHidden();

    // A new incident opens on its own page, where updates are posted, with
    // no "Discard changes?" prompt in the way (UX re-check N2).
    await expect(page).toHaveURL(/\/incidents\/(?!config)[^/]+(\?|$)/, {
      timeout: NAV_TIMEOUT,
    });
    await expect(
      page.getByRole("dialog", { name: "Discard changes?" }),
    ).toHaveCount(0);

    // It is in the table with an "Investigating" status badge (the default
    // status for a freshly reported incident).
    await page.goto("/incidents", { timeout: NAV_TIMEOUT });
    const row = page.getByRole("row", { name: new RegExp(INCIDENT_TITLE) });
    await expect(row).toBeVisible();
    await expect(row.getByText("Investigating")).toBeVisible();
  });

  test("the system detail panel NAMES the single incident", async ({
    page,
  }) => {
    // Feature: with exactly ONE active item the panel shows its TITLE instead
    // of a generic "1 active incident" count. The summarising logic is unit
    // tested; nothing proved the title actually reaches the rendered card -
    // the same shape of gap that let inline mentions ship inert.
    await page.goto("/systems", { timeout: NAV_TIMEOUT });
    await expandBrowseSections(page);

    // Scoped to the page body: the sidebar's "Recent" list also links the
  // system once it was visited (its status icon's name is not always part of
  // the link name yet, so `exact` alone cannot tell them apart).
  const detailLink = page.locator("#main-content").getByRole("link", { name: SYSTEM_NAME, exact: true });
    await expect(detailLink).toBeVisible({ timeout: NAV_TIMEOUT });
    const href = await detailLink.getAttribute("href");
    await page.goto(href ?? "", { timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("heading", { name: SYSTEM_NAME }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    await expect(
      page.getByText(INCIDENT_TITLE, { exact: false }).first(),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
  });

  test("opens the incident detail page via the system history", async ({
    page,
  }) => {
    // Browse to the system, then jump to its incident history and into the
    // incident detail page - the real user navigation path.
    await gotoSystemIncidentHistory(page);

    // Click the incident entry to open its detail page.
    await page.getByRole("row", { name: new RegExp(INCIDENT_TITLE) }).click();
    await expect(page).toHaveURL(/\/incidents\/(?!config)[^/]+(\?|$)/, {
      timeout: NAV_TIMEOUT,
    });

    // Detail page renders the incident as the page title and its description.
    await expect(
      page.getByRole("heading", { name: INCIDENT_TITLE }),
    ).toBeVisible();
    await expect(page.getByText(INCIDENT_DESCRIPTION)).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Incident details" }),
    ).toBeVisible();
    // The affected system is listed.
    await expect(
      page.getByText(SYSTEM_NAME, { exact: false }).first(),
    ).toBeVisible();
  });

  test("resolves the incident from the detail page and reflects the new status", async ({
    page,
  }) => {
    // Re-derive the detail URL through the same navigation chain (each test gets
    // a fresh page, and detail URLs are id-based which we don't hardcode).
    await gotoSystemIncidentHistory(page);
    await page.getByRole("row", { name: new RegExp(INCIDENT_TITLE) }).click();

    await expect(
      page.getByRole("heading", { name: INCIDENT_TITLE }),
    ).toBeVisible();

    // The detail header exposes a Resolve action while the incident is open.
    const resolveButton = page.getByRole("button", { name: "Resolve" });
    await expect(resolveButton).toBeVisible();
    await resolveButton.click();

    // Status badge flips to "Resolved" and the Resolve button disappears.
    await expect(page.getByText("Resolved").first()).toBeVisible();
    await expect(resolveButton).toBeHidden();
  });

  test("resolved incident is hidden by default and visible via 'Show resolved'", async ({
    page,
  }) => {
    await page.goto("/incidents", { timeout: NAV_TIMEOUT });

    await expect(
      page.getByRole("heading", { name: "Incidents", exact: true }),
    ).toBeVisible();

    // Resolved incidents are filtered out by default. Scope to OUR namespaced
    // incident only - the shared DB may hold other parallel specs' incidents
    // (open or resolved), so we never assert a global empty state, just that
    // our resolved incident is absent from the default (open-only) list.
    const ourRow = page.getByRole("row", { name: new RegExp(INCIDENT_TITLE) });
    await expect(ourRow).toHaveCount(0);

    // Toggling "Show resolved" brings our resolved incident back into the list.
    await page.getByLabel("Show resolved").check();

    await expect(ourRow).toBeVisible();
    await expect(ourRow.getByText("Resolved")).toBeVisible();
  });
});
