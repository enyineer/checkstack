import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import { pickResource } from "./support/pickers";
import { createSystemViaEditor } from "./support/catalog";
import { listRow } from "./support/lists";

/**
 * Authenticated E2E coverage for the SLO app area.
 *
 * Routes under test (the SLO plugin mounts every route under `/slos`):
 *   - `/slos`           SLOs index (view, delete; New and Edit open the editor)
 *   - `/slos/new`       the full-page SLO editor (create)
 *   - `/slos/:id`       objective detail
 *   - `/slos/:id/edit`  the full-page SLO editor (edit)
 *
 * Boot-once variant: the backend boots and the DB is reset ONCE, then all
 * specs run in PARALLEL against that single shared DB. The DB is therefore
 * non-empty and shared, so this file is fully data-isolated: every entity it
 * creates is namespaced with a unique-per-run suffix (`NS`) so parallel specs
 * never collide, and no test asserts on global table state (no empty-state, no
 * global counts). Tests within this file still run serially (the
 * seed-system -> create -> list chain). SLOs target a system, so the create
 * test seeds its own namespaced system through the catalog UI.
 */
test.describe.configure({ mode: "serial" });

// Unique per run so parallel specs sharing one DB never collide.
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SYSTEM_NAME = `SLO E2E System ${NS}`;

test.describe("SLOs", () => {
  test("create flow validates required system and target range", async ({
    page,
  }) => {
    // --- Seed a system via the catalog UI (SLOs target a system) ----------
    await page.goto("/systems?configure=1", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "Systems", exact: true }),
    ).toBeVisible({ timeout: 30_000 });

    // "New system" is always offered once (the empty state's CTA on an empty
    // catalog, the header link otherwise).
    await createSystemViaEditor({ page, name: SYSTEM_NAME });

    // --- Open the SLO editor from the SLOs index ---------------------------
    await page.goto("/slos", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "SLOs" })).toBeVisible({
      timeout: 30_000,
    });

    // The empty-state "New SLO" only renders on an empty objectives list; on
    // a shared DB other specs may have created objectives, so use the
    // always-present header button. It opens the full-page editor.
    await page.getByRole("button", { name: "New SLO", exact: true }).first().click();
    await expect(page).toHaveURL(/\/slos\/new/);
    await expect(
      page.getByRole("heading", { name: "New SLO", level: 1 }),
    ).toBeVisible();

    // One error model: Save is never disabled. Saving an incomplete draft
    // stays on the page, lists every blocker in the save bar (each a jump
    // link) and marks each field inline; the errors then follow the edits.
    const createButton = page.getByRole("button", { name: "Create SLO" });
    const scope = page.getByRole("region", { name: "What to measure" });
    const systemField = scope.getByRole("combobox", { name: /^System/ });

    // EDGE: no system picked.
    await createButton.click();
    await expect(
      page.getByRole("button", { name: "Choose a system" }),
    ).toBeVisible();
    await expect(systemField).toHaveAttribute("aria-invalid", "true");
    await expect(page).toHaveURL(/\/slos\/new/);

    // Pick the seeded system: the system problem clears.
    await pickResource({
      page,
      scope,
      label: /^System/,
      name: SYSTEM_NAME,
    });
    await expect(page.getByText("Choose a system.")).toHaveCount(0);

    // EDGE: a target above 100 is rejected (range is 0-100).
    const targetInput = page.getByRole("spinbutton", { name: /^Target/ });
    await targetInput.fill("150");
    await targetInput.blur();
    await expect(
      page.getByRole("button", { name: "Enter a number from 0 to 100%" }),
    ).toBeVisible();
    await expect(targetInput).toHaveAttribute("aria-invalid", "true");

    // EDGE: a negative target is rejected too.
    await targetInput.fill("-5");
    await targetInput.blur();
    await expect(
      page.getByRole("button", { name: "Enter a number from 0 to 100%" }),
    ).toBeVisible();
    await expect(targetInput).toHaveAttribute("aria-invalid", "true");

    // EDGE: a window below 1 day is rejected with its own error.
    await targetInput.fill("99.9");
    const windowInput = page.getByRole("spinbutton", {
      name: /^Period/,
    });
    await windowInput.fill("0");
    await windowInput.blur();
    await expect(
      page.getByRole("button", { name: "Enter a time from 1 day to 3650 days" }),
    ).toBeVisible();
    await expect(windowInput).toHaveAttribute("aria-invalid", "true");

    // Saving while it is still invalid stays on the editor.
    await createButton.click();
    await expect(page).toHaveURL(/\/slos\/new/);

    // --- Happy path: a valid target + window clears every problem and saves.
    await windowInput.fill("30");
    await expect(page.getByText("Fix before saving:")).toHaveCount(0);
    // The target preview says what the target allows.
    await expect(
      page.getByText(/about 43 minutes of downtime allowed/).first(),
    ).toBeVisible();
    await createButton.click();

    // Saving opens the new SLO's detail page.
    await expect(
      page.getByRole("heading", { name: `${SYSTEM_NAME}, 99.9% over 30 days` }),
    ).toBeVisible({ timeout: 30_000 });

    // The new objective shows up in the objectives table. Scope to OUR
    // namespaced system's row only - the shared DB may hold other specs'
    // objectives, so we never assert on global table contents. The target and
    // window values are not unique per run, so we assert them within our row.
    await page.goto("/slos", { waitUntil: "domcontentloaded" });
    const objectiveRow = listRow({ page, text: SYSTEM_NAME });
    await expect(objectiveRow).toBeVisible({ timeout: 30_000 });
    await expect(objectiveRow).toContainText("99.9%");
    await expect(objectiveRow).toContainText("over 30 days");
  });

  test("index lists the created SLO and links to its detail page", async ({
    page,
  }) => {
    await page.goto("/slos", { waitUntil: "domcontentloaded" });

    await expect(page.getByRole("heading", { name: "SLOs" })).toBeVisible({
      timeout: 30_000,
    });

    // The row's objective cell links to the detail page (its name is
    // "<target>% over <window> days"). Scoped to our own row - we never assert a
    // global empty state or count on the shared DB.
    const row = listRow({ page, text: SYSTEM_NAME });
    await expect(row).toBeVisible();
    await row.getByRole("link", { name: `${SYSTEM_NAME}, 99.9% over 30 days`, exact: true }).click();

    await expect(
      page.getByRole("heading", { name: `${SYSTEM_NAME}, 99.9% over 30 days` }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByText(`Target for ${SYSTEM_NAME}, measured by all its health checks`),
    ).toBeVisible();

    // Detail status cards are present.
    await expect(page.getByText("Up over 30 days").first()).toBeVisible();
    await expect(page.getByText("Downtime left", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Pace", { exact: true })).toBeVisible();
  });

  test("edits the SLO from its detail page", async ({ page }) => {
    await page.goto("/slos", { waitUntil: "domcontentloaded" });
    const row = listRow({ page, text: SYSTEM_NAME });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.getByRole("link", { name: `${SYSTEM_NAME}, 99.9% over 30 days`, exact: true }).click();

    await page.getByRole("button", { name: "Edit SLO" }).click();
    await expect(page).toHaveURL(/\/slos\/[^/]+\/edit$/);
    await expect(
      page.getByRole("heading", { name: new RegExp(SYSTEM_NAME), level: 1 }),
    ).toBeVisible();
    // The scope is fixed: shown, not editable.
    await expect(
      page.getByRole("region", { name: "What to measure" }).getByText(SYSTEM_NAME),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "No changes" })).toBeDisabled();

    await page.getByRole("button", { name: "7 days", exact: true }).click();
    await page.getByRole("button", { name: "Save changes" }).click();

    // Saving returns to the detail page with the new window.
    await expect(
      page.getByRole("heading", { name: `${SYSTEM_NAME}, 99.9% over 7 days` }),
    ).toBeVisible({ timeout: 30_000 });
  });
});
