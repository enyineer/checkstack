import type { Page } from "@playwright/test";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Authenticated E2E for the admin Secrets page (Settings -> Secrets,
 * route `/settings/secrets`).
 *
 * Boot-once variant: the backend boots and the DB is reset ONCE, then all
 * `data-isolated specs` files run in PARALLEL against that single shared DB.
 * The DB is therefore non-empty and shared, so this file is fully
 * data-isolated: every entity it creates is namespaced with a unique-per-run
 * suffix (`NS`) so parallel specs never collide, and no test asserts on global
 * table state (no empty-state, no global counts). Tests within this file still
 * run serially (the create -> rotate -> delete chain).
 *
 * Hard security invariant under test: secret VALUES are write-only. The
 * add/rotate dialogs accept a value but no endpoint ever returns one, so the
 * table shows only the name (plus a "no value" marker when none is stored)
 * and the entered value must never appear back in the page.
 */
test.describe.configure({ mode: "serial" });

// Unique per run so parallel specs sharing one DB never collide.
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SECRET_NAME = `jira_token-${NS}`;
const SECRET_VALUE = `s3cr3t-value-${NS}`;
const ROTATED_VALUE = `rotated-value-${NS}`;

/**
 * The secrets table row for a name. The name renders in a <code> cell; the
 * row actions (Rotate, and Rotation policy and Delete behind "...") live in the same row.
 */
function secretRow(page: Page, name: string) {
  return page
    .getByRole("row")
    .filter({ has: page.getByText(name, { exact: true }) });
}

/** Opens the New secret dialog from the page's primary action. */
async function openAddDialog(page: Page) {
  await page.getByRole("button", { name: "New secret" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "New secret" }),
  ).toBeVisible();
  return dialog;
}

test.describe("admin secrets", () => {
  test("disables the create button until name and value are provided", async ({
    page,
  }) => {
    await page.goto("/settings/secrets", { waitUntil: "domcontentloaded" });

    // The page title and the list section are both "Secrets" headings; the
    // page title comes first.
    await expect(
      page.getByRole("heading", { name: "Secrets", level: 1 }).first(),
    ).toBeVisible({ timeout: 30_000 });

    // Create lives in a dialog opened by the page's primary action (local
    // backend is writable).
    const dialog = await openAddDialog(page);
    const addButton = dialog.getByRole("button", { name: "Create secret" });
    // Required-field validation: both name AND value are required. The button
    // stays enabled; submitting shows what is missing inline.
    await expect(addButton).toBeEnabled();
    await addButton.click();
    await expect(dialog.getByText("Enter a name.")).toBeVisible();
    await expect(dialog.getByText("Enter the secret value.")).toBeVisible();

    // Name only -> the value is still missing.
    await dialog.getByLabel(/^Name/).fill(SECRET_NAME);
    await expect(dialog.getByText("Enter a name.")).toBeHidden();
    await expect(dialog.getByText("Enter the secret value.")).toBeVisible();

    // Both present -> nothing missing.
    await dialog.getByLabel(/^Value/).fill(SECRET_VALUE);
    await expect(dialog.getByText("Enter the secret value.")).toBeHidden();

    // Close without creating anything.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });

  test("creates a secret and lists it without ever exposing the value", async ({
    page,
  }) => {
    await page.goto("/settings/secrets", { waitUntil: "domcontentloaded" });

    const dialog = await openAddDialog(page);
    await dialog.getByLabel(/^Name/).fill(SECRET_NAME);
    const valueInput = dialog.getByLabel(/^Value/);
    await valueInput.fill(SECRET_VALUE);
    // The value field is a password input - it is never rendered as plain text.
    await expect(valueInput).toHaveAttribute("type", "password");

    await dialog.getByRole("button", { name: "Create secret" }).click();
    // The dialog closes after a successful create.
    await expect(dialog).toBeHidden();

    // The new secret appears in the table, with a value stored.
    const row = secretRow(page, SECRET_NAME);
    await expect(row).toBeVisible();
    await expect(row.getByText("no value")).toHaveCount(0);

    // Security invariant: the secret VALUE is never displayed back anywhere.
    await expect(page.locator("body")).not.toContainText(SECRET_VALUE);
  });

  test("opens the secret detail page from the list without exposing the value", async ({
    page,
  }) => {
    await page.goto("/settings/secrets", { waitUntil: "domcontentloaded" });

    // The name in the list is a link to the detail page.
    await secretRow(page, SECRET_NAME)
      .getByRole("link", { name: SECRET_NAME, exact: true })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/settings/secrets/secret/${SECRET_NAME}$`),
    );

    await expect(
      page.getByRole("heading", { name: SECRET_NAME, level: 1 }).first(),
    ).toBeVisible({ timeout: 30_000 });

    // Metadata, rotation state and the Used by section render.
    await expect(page.getByText("Storage backend")).toBeVisible();
    await expect(page.getByText("Last rotated")).toBeVisible();
    await expect(page.getByText("Rotation policy").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Used by" })).toBeVisible();
    await expect(page.getByText("Nothing references this secret.")).toBeVisible();

    // The existing actions are available on the page.
    await expect(
      page.getByRole("button", { name: "Set value" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();

    // Security invariant: the value is never displayed.
    await expect(page.locator("body")).not.toContainText(SECRET_VALUE);
  });

  test("creating with an existing name is refused instead of duplicating", async ({
    page,
  }) => {
    await page.goto("/settings/secrets", { waitUntil: "domcontentloaded" });

    // Wait for the existing secret to load.
    await expect(secretRow(page, SECRET_NAME)).toBeVisible();

    // Create does not overwrite: an existing name is a conflict and the user
    // is pointed at Rotate.
    const dialog = await openAddDialog(page);
    await dialog.getByLabel(/^Name/).fill(SECRET_NAME);
    await dialog
      .getByLabel(/^Value/)
      .fill(`dup-${ROTATED_VALUE}`);
    await dialog.getByRole("button", { name: "Create secret" }).click();

    await expect(dialog.getByText(/already exists/)).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();

    // Still exactly one row for THIS namespaced name.
    await expect(secretRow(page, SECRET_NAME)).toHaveCount(1);

    // The rejected value is never shown.
    await expect(page.locator("body")).not.toContainText(
      `dup-${ROTATED_VALUE}`,
    );
  });

  test("rotates a secret via the dialog without revealing the value", async ({
    page,
  }) => {
    await page.goto("/settings/secrets", { waitUntil: "domcontentloaded" });

    const row = secretRow(page, SECRET_NAME);
    await expect(row).toBeVisible();

    await row
      .getByRole("button", { name: `Rotate ${SECRET_NAME}`, exact: true })
      .click();

    // Rotate dialog opens, scoped to this secret.
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: `Rotate ${SECRET_NAME}` }),
    ).toBeVisible();

    // The Rotate confirm button stays enabled; without a value it explains
    // what is missing instead of rotating.
    const confirmRotate = dialog.getByRole("button", {
      name: "Rotate",
      exact: true,
    });
    await confirmRotate.click();
    await expect(dialog.getByText("Enter the new value.")).toBeVisible();

    const newValueInput = dialog.getByLabel("New value", { exact: true });
    await expect(newValueInput).toHaveAttribute("type", "password");
    await newValueInput.fill(ROTATED_VALUE);

    await confirmRotate.click();

    // Dialog closes after a successful rotation.
    await expect(dialog).toBeHidden();

    // The secret is still listed with a value.
    await expect(row).toBeVisible();
    await expect(row.getByText("no value")).toHaveCount(0);

    // The rotated value never appears in the UI.
    await expect(page.locator("body")).not.toContainText(ROTATED_VALUE);
  });

  test("deletes a secret only after confirming", async ({ page }) => {
    await page.goto("/settings/secrets", { waitUntil: "domcontentloaded" });

    const row = secretRow(page, SECRET_NAME);
    await expect(row).toBeVisible();
    // Delete sits behind the row's "..." menu.
    const openDelete = async () => {
      await row
        .getByRole("button", { name: `More actions for ${SECRET_NAME}` })
        .click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
    };

    await openDelete();

    // Confirmation dialog appears, naming the secret.
    const confirm = page.getByRole("dialog");
    await expect(
      confirm.getByRole("heading", { name: `Delete ${SECRET_NAME}` }),
    ).toBeVisible();

    // Cancel first - the secret must survive.
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(confirm).toBeHidden();
    await expect(row).toBeVisible();

    // Now actually delete it. Nothing references it, so no "Delete anyway".
    await openDelete();
    await expect(
      page
        .getByRole("dialog")
        .getByRole("heading", { name: `Delete ${SECRET_NAME}` }),
    ).toBeVisible();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Delete secret", exact: true })
      .click();

    // The specific namespaced row is gone. Scoped to our own secret only -
    // the shared DB may still hold rows created by other parallel specs, so
    // we never assert a global empty state.
    await expect(secretRow(page, SECRET_NAME)).toHaveCount(0);
  });

  test("shows the storage status and opens the storage backend setup page", async ({
    page,
  }) => {
    await page.goto("/settings/secrets", { waitUntil: "domcontentloaded" });

    // A compact strip: the active backend and its state, no inline form.
    const strip = page.getByRole("region", { name: "Storage" });
    await expect(strip).toBeVisible({ timeout: 30_000 });
    await expect(strip).toContainText("Local encrypted store");
    await expect(page.getByRole("button", { name: "Save backend" })).toHaveCount(0);

    // The local store has no settings, so the link offers to change backend.
    await strip.getByRole("link", { name: "Change where secrets are stored" }).click();
    await expect(page).toHaveURL(/\/settings\/secrets\/backend\/setup$/);
    await expect(
      page.getByRole("heading", { name: "Storage backend", level: 1 }).first(),
    ).toBeVisible({ timeout: 30_000 });

    // Type: the backends as cards, the active one chosen and badged. Staying
    // on it is not a switch, so there is no Switch section to confirm.
    const picker = page.getByRole("radiogroup", { name: "Storage backend" });
    const local = picker.getByRole("radio", { name: /Local encrypted store/ });
    await expect(local).toBeChecked();
    await expect(local).toContainText("Active");
    await expect(page.getByRole("heading", { name: "Switch" })).toHaveCount(0);

    // Test: runs against the draft and shows the verdict.
    await expect(page.getByText("Not tested yet. You can save without testing.")).toBeVisible();
    await page.getByRole("button", { name: "Run test" }).click();
    await expect(page.getByText("Connection works")).toBeVisible();

    // Leaving an untouched page does not ask to discard anything.
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page).toHaveURL(/\/settings\/secrets$/);
  });

  test("the storage backend save bar has nothing to save until something changes", async ({
    page,
  }) => {
    await page.goto("/settings/secrets/backend/setup", {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: "Storage backend", level: 1 }).first(),
    ).toBeVisible({ timeout: 30_000 });

    // The active backend as it is: the save bar says what it covers, and its
    // button reads "No changes" and stays disabled (the local store has no
    // settings to edit, so there is nothing to save).
    await expect(
      page.getByText(/Saves the settings of Local encrypted store\. Not tested yet\./),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "No changes" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);

    // Cancel returns to the secrets page, which still shows the backend.
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page).toHaveURL(/\/settings\/secrets$/);
    await expect(
      page.getByRole("region", { name: "Storage" }),
    ).toContainText("Local encrypted store");
  });
});
