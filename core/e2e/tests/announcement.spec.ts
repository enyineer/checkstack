import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Boot-once, data-isolated E2E coverage for the Announcements area.
 *
 * This variant runs under the boot-once harness: the backend + DB are booted
 * and reset ONCE, then all `data-isolated specs` files run in PARALLEL
 * (workers=4) against that single shared backend/DB. The DB is therefore
 * SHARED and NON-EMPTY, so this file must be fully self-contained and data
 * isolated:
 *
 * - Every created entity is namespaced with a unique-per-run suffix so parallel
 *   specs sharing the DB never collide.
 * - There are NO global-state assertions (no "No announcements yet" empty
 *   state, no global table counts). Every assertion is scoped to this file's
 *   own namespaced rows.
 *
 * Tests within this file still run serially on one worker; parallelism is
 * ACROSS spec files.
 *
 * Routes: /settings/announcements (manage page), /settings/announcements/new
 * and /settings/announcements/:id/edit (the full-page editor). Active announcements with a
 * dashboard/both display mode also surface on the dashboard ("/").
 */
test.describe.configure({ mode: "serial" });

const MANAGE_ROUTE = "/settings/announcements";

// Unique-per-run namespace so parallel boot-once spec files sharing one DB
// never collide on persisted+asserted values (titles / messages).
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const TITLE = `Planned maintenance-${NS}`;
const EDITED_TITLE = `Planned maintenance (updated)-${NS}`;
const MESSAGE = `Scheduled downtime this weekend-${NS}.`;

test.describe("announcements (boot-once)", () => {
  test("validates that title and message are required", async ({ page }) => {
    await page.goto(MANAGE_ROUTE, { waitUntil: "domcontentloaded" });

    // Page chrome: the settings shell titles the page "Announcements" (the
    // list card repeats it, so take the first heading).
    await expect(
      page
        .getByRole("heading", { name: "Announcements", level: 1 })
        .first(),
    ).toBeVisible({ timeout: 30_000 });

    // The DB is shared/non-empty, so the empty-state button may not exist.
    // The header "New announcement" action is always present; it opens the
    // full-page editor.
    await page.getByRole("button", { name: "New announcement" }).click();
    await expect(page).toHaveURL(/\/settings\/announcements\/new$/);
    await expect(
      page.getByRole("heading", { name: "New announcement", level: 1 }),
    ).toBeVisible();

    // Save is never disabled: pressing it with an empty draft lists what to
    // fix in the save bar (each a jump link) and creates nothing.
    await page.getByRole("button", { name: "Create announcement" }).click();
    await expect(page.getByRole("button", { name: "Enter a title" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Write a message" })).toBeVisible();
    await expect(page).toHaveURL(/\/settings\/announcements\/new$/);

    // With a message, only the title is left to fix.
    await page.getByRole("textbox", { name: "Message" }).fill("Some message");
    await expect(page.getByRole("button", { name: "Write a message" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Enter a title" })).toBeVisible();

    // Cancel goes back to the list after confirming the discard.
    await page.getByRole("button", { name: "Cancel" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Discard changes" })
      .click();
    await expect(page).toHaveURL(/\/settings\/announcements$/);
  });

  test("creates an announcement and it appears in the table", async ({
    page,
  }) => {
    await page.goto(MANAGE_ROUTE, { waitUntil: "domcontentloaded" });

    await page.getByRole("button", { name: "New announcement" }).click();
    await expect(
      page.getByRole("heading", { name: "New announcement", level: 1 }),
    ).toBeVisible();

    await page.getByLabel("Title", { exact: true }).fill(TITLE);
    await page.getByRole("textbox", { name: "Message" }).fill(MESSAGE);

    // The live preview follows the draft.
    await expect(
      page.getByRole("region", { name: "Preview" }).getByText(TITLE).first(),
    ).toBeVisible();

    await page.getByRole("button", { name: "Create announcement" }).click();

    // Saving returns to the list.
    await expect(page).toHaveURL(/\/settings\/announcements$/, {
      timeout: 30_000,
    });

    // Our namespaced row is rendered with default Info severity and an Active
    // status (default active=true, no schedule window).
    await expect(page.getByRole("cell", { name: TITLE })).toBeVisible();

    const row = page.getByRole("row", { name: new RegExp(NS) });
    await expect(row.getByText("Info")).toBeVisible();
    await expect(row.getByText("Active")).toBeVisible();
  });

  test("surfaces the active announcement on Home", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });

    // A new announcement shows as the banner above the app (Home's cards
    // skip what the banner already shows, so it is listed once).
    await expect(page.getByText(TITLE, { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText(TITLE, { exact: true })).toHaveCount(1);

    // Expanding the banner reveals the markdown message body.
    await page.getByRole("button", { name: `Details of ${TITLE}` }).click();
    await expect(page.getByText(MESSAGE)).toBeVisible();
  });

  test("edits the announcement title", async ({ page }) => {
    await page.goto(MANAGE_ROUTE, { waitUntil: "domcontentloaded" });

    const row = page.getByRole("row", { name: new RegExp(NS) });
    await expect(row).toBeVisible({ timeout: 30_000 });

    // Select the Edit action by its accessible name so the assertion is robust
    // to other row buttons (e.g. the reorder Move up/down controls).
    await row.getByRole("button", { name: "Edit announcement" }).click();

    await expect(page).toHaveURL(/\/settings\/announcements\/[^/]+\/edit$/);
    await expect(
      page.getByRole("heading", { name: "Edit announcement", level: 1 }),
    ).toBeVisible();

    // Existing values are pre-filled; nothing to save yet.
    const title = page.getByLabel("Title", { exact: true });
    await expect(title).toHaveValue(TITLE);
    await expect(page.getByRole("button", { name: "No changes" })).toBeDisabled();

    await title.fill(EDITED_TITLE);
    await page.getByRole("button", { name: "Save changes" }).click();

    await expect(page).toHaveURL(/\/settings\/announcements$/, {
      timeout: 30_000,
    });
    await expect(page.getByRole("cell", { name: EDITED_TITLE })).toBeVisible();
    await expect(
      page.getByRole("cell", { name: TITLE, exact: true }),
    ).toBeHidden();
  });

  test("requires confirmation before deleting and removes the announcement", async ({
    page,
  }) => {
    await page.goto(MANAGE_ROUTE, { waitUntil: "domcontentloaded" });

    const row = page.getByRole("row", { name: new RegExp(NS) });
    await expect(row).toBeVisible({ timeout: 30_000 });

    // Open the delete confirmation via the trash action, selected by its
    // accessible name (robust to the reorder Move up/down controls).
    await row.getByRole("button", { name: "Delete announcement" }).click();

    const confirm = page.getByRole("dialog");
    await expect(
      confirm.getByRole("heading", { name: "Delete announcement" }),
    ).toBeVisible();
    await expect(
      confirm.getByText(
        "Are you sure you want to delete this announcement? This action cannot be undone.",
      ),
    ).toBeVisible();

    // Cancelling keeps the announcement.
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(confirm).toBeHidden();
    await expect(page.getByRole("cell", { name: EDITED_TITLE })).toBeVisible();

    // Now actually delete it.
    await row.getByRole("button", { name: "Delete announcement" }).click();
    await expect(
      page.getByRole("dialog").getByRole("heading", {
        name: "Delete announcement",
      }),
    ).toBeVisible();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Delete" })
      .click();

    // Our specific namespaced row is gone. We do NOT assert a global empty
    // state: the DB is shared and other rows may exist.
    await expect(page.getByRole("cell", { name: EDITED_TITLE })).toBeHidden();
    await expect(page.getByRole("row", { name: new RegExp(NS) })).toHaveCount(0);
  });
});
