import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import { pickResource } from "./support/pickers";

/**
 * Authenticated E2E coverage for the SLO app area.
 *
 * Routes under test (the SLO plugin mounts every route under `/slos`):
 *   - `/slos`        SLOs index (view, create, edit, delete)
 *   - `/slos/:id`     objective detail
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

    // The "Add your first system" CTA only renders on an empty catalog; on a
    // shared, non-empty DB other specs may have already seeded systems, so use
    // the always-present "Add system" header link instead.
    await page.getByRole("link", { name: "Add system", exact: true }).click();

    const systemDialog = page.getByRole("dialog");
    await expect(
      systemDialog.getByRole("heading", { name: "Add system" }),
    ).toBeVisible();
    await systemDialog.getByLabel("Name").fill(SYSTEM_NAME);
    await systemDialog
      .getByRole("button", { name: "Add system" })
      .click();

    // Toast confirms creation and the dialog closes.
    await expect(systemDialog).toBeHidden({ timeout: 30_000 });

    // --- Open the SLO editor on the SLOs index ----------------------------
    await page.goto("/slos", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "SLOs" })).toBeVisible({
      timeout: 30_000,
    });

    // The "New SLO" CTA only renders on an empty objectives list;
    // on a shared DB other specs may have created objectives, so use the
    // always-present "New SLO" header button instead.
    await page.getByRole("button", { name: "New SLO", exact: true }).first().click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "New SLO" }),
    ).toBeVisible();

    // One error model: Save is never disabled. Saving an incomplete form
    // keeps the dialog open, lists every problem in a summary on top and
    // marks each field inline; the errors then follow the edits live.
    const createButton = dialog.getByRole("button", { name: "Create SLO" });
    const problems = dialog.getByRole("alert", { name: /to save$/ });
    const systemField = dialog.getByRole("combobox", { name: /^System/ });

    // EDGE: no system picked.
    await createButton.click();
    await expect(problems).toContainText("System is required.");
    await expect(systemField).toHaveAttribute("aria-invalid", "true");
    await expect(
      dialog.getByRole("heading", { name: "New SLO" }),
    ).toBeVisible();

    // Pick the seeded system: the system problem clears.
    await pickResource({
      page,
      scope: dialog,
      label: /^System/,
      name: SYSTEM_NAME,
    });
    await expect(dialog.getByText("System is required.")).toHaveCount(0);

    // EDGE: a target above 100 is rejected (range is 0-100).
    const targetInput = dialog.getByRole("spinbutton", { name: /^Target/ });
    await targetInput.fill("150");
    await targetInput.blur();
    await expect(problems).toContainText("Must be at most 100%.");
    await expect(targetInput).toHaveAttribute("aria-invalid", "true");

    // EDGE: a negative target is rejected too.
    await targetInput.fill("-5");
    await targetInput.blur();
    await expect(problems).toContainText("Must be at least 0%.");
    await expect(targetInput).toHaveAttribute("aria-invalid", "true");

    // EDGE: a window below 1 day is rejected with its own error.
    await targetInput.fill("99.9");
    const windowInput = dialog.getByRole("spinbutton", {
      name: /^Rolling window/,
    });
    await windowInput.fill("0");
    await windowInput.blur();
    await expect(problems).toContainText("Must be at least 1 day.");
    await expect(windowInput).toHaveAttribute("aria-invalid", "true");

    // Saving while it is still invalid keeps the dialog open.
    await createButton.click();
    await expect(
      dialog.getByRole("heading", { name: "New SLO" }),
    ).toBeVisible();

    // --- Happy path: a valid target + window clears every problem and saves.
    await windowInput.fill("30");
    await expect(problems).toHaveCount(0);
    await createButton.click();

    await expect(dialog).toBeHidden();

    // The new objective shows up in the objectives table. Scope to OUR
    // namespaced system's row only - the shared DB may hold other specs'
    // objectives, so we never assert on global table contents. The target and
    // window values are not unique per run, so we assert them within our row.
    const objectiveRow = page.getByRole("row", { name: new RegExp(SYSTEM_NAME) });
    await expect(objectiveRow).toBeVisible();
    await expect(objectiveRow).toContainText("99.9%");
    await expect(objectiveRow).toContainText("30d");
  });

  test("index lists the created SLO and links to its detail page", async ({
    page,
  }) => {
    await page.goto("/slos", { waitUntil: "domcontentloaded" });

    await expect(page.getByRole("heading", { name: "SLOs" })).toBeVisible({
      timeout: 30_000,
    });

    // The row's objective cell links to the detail page (title is
    // "<target>% / <window>d SLO"). Scoped to our own row - we never assert a
    // global empty state or count on the shared DB.
    const row = page.getByRole("row", { name: new RegExp(SYSTEM_NAME) });
    await expect(row).toBeVisible();
    await row.getByRole("link", { name: "99.9% over 30d" }).click();

    await expect(
      page.getByRole("heading", { name: "99.9% / 30d SLO" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByText(`System: ${SYSTEM_NAME}`),
    ).toBeVisible();

    // Detail status cards are present.
    await expect(
      page.getByText("Current availability"),
    ).toBeVisible();
    await expect(page.getByText("Error budget", { exact: true })).toBeVisible();
    await expect(page.getByText("Burn rate", { exact: true })).toBeVisible();
  });
});
