import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Authenticated E2E coverage for the Automations area.
 *
 * Boot-once variant: the backend boots and the DB is reset ONCE, then all
 * boot-once specs run in PARALLEL against that single shared DB. The DB is
 * therefore non-empty and shared, so this file is fully data-isolated: every
 * entity it creates is namespaced with a unique-per-run suffix (`NS`) so
 * parallel specs never collide, and no test asserts on global table state (no
 * "No automations yet" empty-state, no global counts). Tests within this file
 * still run serially (the create -> toggle -> round-trip -> delete chain).
 *
 * Creating an automation requires a "Run as" service account. The create test
 * therefore provisions one via the Applications admin (auth settings), which is
 * the documented prerequisite for a saveable automation. Every later test
 * depends on the automation created in `create a new automation` running first.
 */
test.describe.configure({ mode: "serial" });

// Unique per run so parallel specs sharing one DB never collide.
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SERVICE_ACCOUNT_NAME = `Automation Runner-${NS}`;
const AUTOMATION_NAME = `E2E Automation-${NS}`;

/**
 * Provision an external application (service account) the automation editor's
 * "Run as" picker can bind. A brand-new install has none, and saving an
 * automation without one is blocked by the editor.
 */
async function createServiceAccount({
  page,
  name,
}: {
  page: import("@playwright/test").Page;
  name: string;
}): Promise<void> {
  await page.goto("/settings/access/applications");
  await expect(
    page.getByRole("heading", { name: "External applications" }),
  ).toBeVisible({ timeout: 20_000 });

  await page.getByRole("button", { name: "New application" }).click();

  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "New application" }),
  ).toBeVisible();
  await dialog.getByLabel("Name").fill(name);
  // The dialog's confirm button reads "Create application" (the page's opener
  // button reads "New application").
  await dialog.getByRole("button", { name: "Create application", exact: true }).click();

  // On success the one-time secret dialog appears; dismiss it.
  await expect(
    page.getByRole("button", { name: "Done" }),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Done" }).click();

  // The application now shows in the table - proof it's persisted and bindable.
  // Scope to the desktop table: the ResponsiveTable's display:none
  // MobileCardList duplicates the name, which would trip strict mode.
  await expect(page.getByRole("table").getByText(name)).toBeVisible();
}

test.describe("automations", () => {
  test("create page blocks save without a trigger", async ({ page }) => {
    // `/automations/new` is the template picker; the blank editor lives at
    // `/automations/new/blank`. Deep-link straight to the editor under test.
    await page.goto("/automations/new/blank");

    await expect(
      page.getByRole("heading", { name: "New automation" }),
    ).toBeVisible({ timeout: 20_000 });

    // A brand-new draft is incomplete by definition. Save stays clickable (a
    // greyed-out button would be a dead end); the header summarizes what is
    // missing in neutral wording until a save is attempted.
    const saveButton = page.getByRole("button", { name: "Save" });
    await expect(
      page.getByRole("button", { name: /things? to finish before saving/ }),
    ).toBeVisible();

    // Filling a name alone is not enough - the missing trigger still blocks the
    // save. Attempting it saves nothing, stays on the editor and reveals the
    // problems as "N issues to fix".
    await page.getByRole("textbox", { name: "Name", exact: true }).fill(`No Trigger-${NS}`);
    await saveButton.click();
    await expect(page).toHaveURL(/\/automations\/new\/blank$/);
    const issues = page.getByRole("button", { name: /issues? to fix/ });
    await expect(issues).toBeVisible();

    // The summary spells out the requirement.
    await issues.click();
    await expect(
      page.getByRole("button", { name: "Add at least one trigger." }),
    ).toBeVisible();
  });

  test("create a new automation with a trigger and an action", async ({
    page,
  }) => {
    // Prerequisite: a bindable service account for the "Run as" picker.
    await createServiceAccount({ page, name: SERVICE_ACCOUNT_NAME });

    // `/automations/new` is the template picker; the blank editor lives at
    // `/automations/new/blank`. Deep-link straight to the editor under test.
    await page.goto("/automations/new/blank");
    await expect(
      page.getByRole("heading", { name: "New automation" }),
    ).toBeVisible({ timeout: 20_000 });

    // Name.
    await page.getByRole("textbox", { name: "Name", exact: true }).fill(AUTOMATION_NAME);

    // Run as (Service Account) — pick the one we just created. It lives in
    // the collapsed "Advanced" card after When / If / Then.
    await page.getByRole("button", { name: /^Advanced/ }).click();
    await page.getByLabel("Run as (service account)").click();
    await page
      .getByRole("option", { name: SERVICE_ACCOUNT_NAME })
      .click();

    // Add a trigger via the Add trigger dialog. It opens on Outcomes; the raw
    // Interval trigger lives under "Advanced: events".
    await page.getByRole("button", { name: "Add trigger" }).click();
    const triggerPicker = page.getByRole("dialog", { name: "Add trigger" });
    await expect(triggerPicker).toBeVisible();
    await triggerPicker.getByRole("tab", { name: "Advanced: events" }).click();
    await triggerPicker.getByRole("option", { name: /Interval/ }).first().click();

    // Adding opens the item's editor panel; fill the required interval.
    const triggerPanel = page.getByRole("complementary", { name: /Edit Interval/ });
    await expect(triggerPanel).toBeVisible({ timeout: 15_000 });
    const intervalField = triggerPanel.getByLabel("Interval seconds");
    await expect(intervalField).toBeVisible({ timeout: 15_000 });
    await intervalField.fill("60");
    await triggerPanel.getByRole("button", { name: "Close editor" }).click();

    // Add an action: a "Delay" building block (self-contained, no provider
    // config needed).
    await page.getByRole("button", { name: "Add step" }).click();
    const actionDialog = page.getByRole("dialog", { name: "Add step" });
    await expect(actionDialog).toBeVisible();
    await actionDialog.getByRole("tab", { name: "Building blocks" }).click();
    await actionDialog.getByRole("option", { name: /Delay/ }).first().click();
    const delayPanel = page.getByRole("complementary", { name: /Edit Delay/ });
    if (await delayPanel.isVisible()) {
      await delayPanel.getByRole("button", { name: "Close editor" }).click();
    }

    // The action card is present.
    await expect(
      page.getByRole("button", { name: /Delay/ }).first(),
    ).toBeVisible();

    // Save. Validation must pass, so the button becomes enabled.
    const saveButton = page.getByRole("button", { name: "Save" });
    await expect(saveButton).toBeEnabled({ timeout: 15_000 });
    await saveButton.click();

    // Success: a toast confirms creation and we land on the edit page (the
    // heading becomes the automation name).
    await expect(page.getByText(`Created ${AUTOMATION_NAME}`)).toBeVisible({
      timeout: 15_000,
    });
    await expect(page).toHaveURL(/\/automations\/[^/]+$/);
    await expect(
      page.getByRole("heading", { name: AUTOMATION_NAME }),
    ).toBeVisible();
  });

  test("the new automation appears in the list", async ({ page }) => {
    await page.goto("/automations");

    await expect(
      page.getByRole("heading", { name: "Automations", exact: true }),
    ).toBeVisible({ timeout: 20_000 });
    // Scope to OUR namespaced automation only - the shared DB may hold rows
    // created by other parallel specs, so we never assert a global empty state.
    // Scope to the desktop table: the ResponsiveTable's display:none
    // MobileCardList duplicates the name, which would trip strict mode.
    await expect(
      page.getByRole("table").getByText(AUTOMATION_NAME),
    ).toBeVisible();
    // The trigger badge shows the trigger's display name and never the
    // plugin-defined event id (not even as a tooltip), scoped to our row.
    const row = page.getByRole("row").filter({ hasText: AUTOMATION_NAME });
    const badge = row.getByText("Interval", { exact: true });
    await expect(badge).toBeVisible();
    await expect(badge).not.toHaveAttribute("title", /automation\.interval/);
  });

  test("toggle enable/disable from the list", async ({ page }) => {
    await page.goto("/automations");
    const row = page
      .getByRole("row")
      .filter({ hasText: AUTOMATION_NAME });
    await expect(row).toBeVisible({ timeout: 20_000 });

    // Created enabled, so the toggle offers to disable it.
    const disableToggle = row.getByRole("switch", {
      name: "Disable automation",
    });
    await expect(disableToggle).toBeVisible();
    await expect(disableToggle).toBeChecked();
    await disableToggle.click();

    // The success toast for this toggle is intentionally suppressed (optimistic
    // update - the switch flip is the feedback), so assert the switch STATE
    // flips instead. The row now offers to enable it again, unchecked.
    const enableToggle = row.getByRole("switch", {
      name: "Enable automation",
    });
    await expect(enableToggle).toBeVisible({ timeout: 15_000 });
    await expect(enableToggle).not.toBeChecked();
    await enableToggle.click();
    // Flips back to the disable affordance, checked.
    await expect(disableToggle).toBeVisible({ timeout: 15_000 });
    await expect(disableToggle).toBeChecked();
  });

  test("Visual ↔ YAML round-trips without data loss", async ({ page }) => {
    await page.goto("/automations");
    await page
      .getByRole("row")
      .filter({ hasText: AUTOMATION_NAME })
      .getByText(AUTOMATION_NAME)
      .click();

    await expect(
      page.getByRole("heading", { name: AUTOMATION_NAME }),
    ).toBeVisible({ timeout: 20_000 });

    // Visual tab: trigger + action are present.
    await expect(
      page.getByRole("button", { name: /Interval/ }).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Delay/ }).first(),
    ).toBeVisible();

    // Switch to YAML — the serialized definition must carry the same data.
    await page.getByRole("tab", { name: "YAML" }).click();
    // Monaco renders the document text in the DOM, so we can assert on it
    // without typing into the editor.
    await expect(page.getByText("automation.interval").first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText("delay").first()).toBeVisible();
    await expect(page.getByText("intervalSeconds").first()).toBeVisible();

    // Switch back to Visual — the cards survive the round-trip (no data loss).
    await page.getByRole("tab", { name: "Visual" }).click();
    await expect(
      page.getByRole("button", { name: /Interval/ }).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Delay/ }).first(),
    ).toBeVisible();
  });

  test("invalid YAML blocks switching back to Visual", async ({ page }) => {
    await page.goto("/automations");
    await page
      .getByRole("row")
      .filter({ hasText: AUTOMATION_NAME })
      .getByText(AUTOMATION_NAME)
      .click();

    await expect(
      page.getByRole("heading", { name: AUTOMATION_NAME }),
    ).toBeVisible({ timeout: 20_000 });

    await page.getByRole("tab", { name: "YAML" }).click();
    // Wait for the editor to render the existing content before editing it.
    await expect(page.getByText("automation.interval").first()).toBeVisible({
      timeout: 15_000,
    });

    // Replace the whole document with a single line of clearly-invalid YAML.
    const editor = page.locator(".monaco-editor").first();
    await editor.click();
    const selectAll = process.platform === "darwin" ? "Meta+A" : "Control+A";
    await page.keyboard.press(selectAll);
    await page.keyboard.press("Delete");
    await page.keyboard.type(": : :");

    // Attempting to switch to Visual is refused while the YAML is unparseable.
    await page.getByRole("tab", { name: "Visual" }).click();
    await expect(
      page.getByText(/YAML is invalid/i),
    ).toBeVisible({ timeout: 15_000 });
    // We stay on the YAML tab (Visual switch was rejected).
    await expect(page.getByRole("tab", { name: "YAML" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  test("the runs page renders an empty state", async ({ page }) => {
    await page.goto("/automations");
    await page
      .getByRole("row")
      .filter({ hasText: AUTOMATION_NAME })
      .getByRole("button", { name: "View runs" })
      .click();

    await expect(
      page.getByRole("heading", { name: `${AUTOMATION_NAME} - runs` }),
    ).toBeVisible({ timeout: 20_000 });
    // No runs have happened, so an empty state renders. Which one depends on
    // whether a filter is active: the unfiltered "No runs yet" or, when a facet
    // is applied, "No runs match this filter". Accept either (the test asserts
    // an empty state renders, not which), and allow the runs query to load.
    await expect(
      page.getByText(/No runs yet|No runs match this filter/),
    ).toBeVisible({ timeout: 20_000 });
    // The back-to-automation affordance is present.
    await expect(
      page.getByRole("link", { name: "Back to automation" }),
    ).toBeVisible();
  });

  test("delete an automation with confirmation", async ({ page }) => {
    await page.goto("/automations");
    const row = page
      .getByRole("row")
      .filter({ hasText: AUTOMATION_NAME });
    await expect(row).toBeVisible({ timeout: 20_000 });

    await row.getByRole("button", { name: "Delete automation" }).click();

    // Confirmation modal.
    const confirm = page.getByRole("dialog");
    await expect(
      confirm.getByRole("heading", { name: `Delete "${AUTOMATION_NAME}"?` }),
    ).toBeVisible();
    await confirm.getByRole("button", { name: "Delete", exact: true }).click();

    // Scoped to OUR own automation only - the shared DB may still hold rows
    // created by other parallel specs, so we never assert a global empty state.
    await expect(page.getByText(AUTOMATION_NAME)).toHaveCount(0, {
      timeout: 15_000,
    });
  });
});

test.describe("Automations page tabs", () => {
  test("each tab opens at its own URL", async ({ page }) => {
    for (const [path, tab] of [
      ["/automations/runs", "Runs"],
      ["/automations/templates", "Templates"],
      ["/automations/playground", "Playground"],
    ] as const) {
      await page.goto(path);
      await expect(
        page.getByRole("tab", { name: tab, selected: true }),
      ).toBeVisible({ timeout: 20_000 });
      await expect(
        page.getByRole("heading", { name: "Page not found" }),
      ).toHaveCount(0);
    }
  });
});
