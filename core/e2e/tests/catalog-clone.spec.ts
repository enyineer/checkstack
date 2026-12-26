import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Authenticated E2E for cloning catalog systems and environments.
 *
 * The clone is deliberately SHALLOW - name (suffixed), description and custom
 * fields only - so these tests assert both halves of that contract: the seeded
 * fields ARE carried over, and the full-page editor states plainly that
 * memberships, links, team access and health checks are not. "Duplicate" opens
 * the create page seeded from the source (`/systems/new?cloneFrom=<id>`,
 * `/systems/environments/new?cloneFrom=<id>`).
 *
 * Boot-once variant: the DB is shared and non-empty, so every entity is
 * namespaced (`NS`) and no test asserts on global table state. Serial, because
 * each clone depends on the record the previous test created.
 *
 * Selectors come from the real component source (`SystemsTab`,
 * `EnvironmentsTab`, `SystemCreatePage`, `EnvironmentEditorPage`, `RowActions` - whose
 * "More actions for <name>" menu holds "Duplicate").
 */
test.describe.configure({ mode: "serial" });

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SYSTEM_NAME = `Clone Source System-${NS}`;
const SYSTEM_DESCRIPTION = `Payments edge (-${NS}).`;
const FIELD_KEY = "baseUrl";
const FIELD_VALUE = `https://payments-${NS}.example.com`;
const ENV_NAME = `Clone Source Env-${NS}`;

const NAV = 30_000;

test.describe("catalog cloning", () => {
  test("creates a system with a description and a custom field", async ({
    page,
  }) => {
    await page.goto("/systems?configure=1", { timeout: NAV });
    await expect(
      page.getByRole("heading", { name: "Systems", exact: true }),
    ).toBeVisible({ timeout: NAV });

    await page.getByRole("link", { name: "New system", exact: true }).click();

    const editor = page.getByRole("main");
    await expect(
      editor.getByRole("heading", { name: "New system" }),
    ).toBeVisible({ timeout: NAV });

    await editor.locator("#system-name").fill(SYSTEM_NAME);
    await editor.locator("#system-description").fill(SYSTEM_DESCRIPTION);

    // Add one custom field - the thing the reporter actually wanted carried
    // across, and the reason cloning exists.
    await editor.getByRole("button", { name: /Add (custom )?field/i }).click();
    await editor.getByPlaceholder(/key/i).last().fill(FIELD_KEY);
    await editor.getByPlaceholder(/value/i).last().fill(FIELD_VALUE);
    // The help behind "How to use these in a health check" shows how checks
    // read the field.
    await editor
      .getByRole("button", { name: "How to use these in a health check" })
      .click();
    await expect(
      editor.getByText(`{{ system.metadata.${FIELD_KEY} }}`),
    ).toBeVisible();

    await editor.getByRole("button", { name: "Create system" }).click();
    await expect(page).toHaveURL(/\/systems\?configure=1&created=/, { timeout: NAV });
    await expect(page.getByText(SYSTEM_NAME).first()).toBeVisible({
      timeout: NAV,
    });
  });

  test("cloning a system seeds a suffixed name, the description and the fields", async ({
    page,
  }) => {
    await page.goto("/systems?configure=1", { timeout: NAV });
    await expect(page.getByText(SYSTEM_NAME).first()).toBeVisible({
      timeout: NAV,
    });

    await page
      .getByRole("button", { name: `More actions for ${SYSTEM_NAME}` })
      .click();
    await page.getByRole("menuitem", { name: "Duplicate" }).click();

    await expect(page).toHaveURL(/\/systems\/new\?cloneFrom=/, { timeout: NAV });
    const editor = page.getByRole("main");
    // A clone opens as a CREATE, titled distinctly so it cannot be mistaken for
    // editing the original.
    await expect(
      editor.getByRole("heading", { name: "Duplicate system" }),
    ).toBeVisible({ timeout: NAV });

    // Suffixed so the copy cannot be confused with - or saved over - its source.
    await expect(editor.locator("#system-name")).toHaveValue(`${SYSTEM_NAME} (copy)`);
    await expect(editor.locator("#system-description")).toHaveValue(
      SYSTEM_DESCRIPTION,
    );
    // The custom field row round-tripped: its key and value inputs hold the
    // source's values.
    await expect(editor.locator(`input[value="${FIELD_KEY}"]`)).toBeVisible();
    await expect(editor.locator(`input[value="${FIELD_VALUE}"]`)).toBeVisible();

    // The editor states what did NOT come along, so nobody assumes the copy
    // inherited the source's checks or memberships.
    await expect(editor.getByText(/Copied from/)).toBeVisible();
    await expect(
      editor.getByText(/health checks are not copied/i),
    ).toBeVisible();

    await editor.getByRole("button", { name: "Create system" }).click();
    await expect(page).toHaveURL(/\/systems\?configure=1&created=/, { timeout: NAV });

    // Both the original and the copy now exist, independently.
    await expect(page.getByText(SYSTEM_NAME, { exact: true }).first()).toBeVisible();
    await expect(
      page.getByText(`${SYSTEM_NAME} (copy)`, { exact: true }).first(),
    ).toBeVisible({ timeout: NAV });
  });

  test("creates an environment, then clones it the same way", async ({
    page,
  }) => {
    // Environments are their own page under Systems now.
    await page.goto("/systems/environments", { timeout: NAV });

    await page
      .getByRole("button", { name: "New environment" })
      .first()
      .click();

    const editor = page.getByRole("main");
    await expect(
      editor.getByRole("heading", { name: "New environment" }),
    ).toBeVisible({ timeout: NAV });
    await editor.locator("#environment-name").fill(ENV_NAME);
    await editor.getByRole("button", { name: "Create environment" }).click();
    await expect(page).toHaveURL(/\/systems\/environments$/, { timeout: NAV });

    await page
      .getByRole("button", { name: `More actions for ${ENV_NAME}` })
      .click();
    await page.getByRole("menuitem", { name: "Duplicate" }).click();
    await expect(
      editor.getByRole("heading", { name: "Duplicate environment" }),
    ).toBeVisible({ timeout: NAV });
    await expect(editor.locator("#environment-name")).toHaveValue(`${ENV_NAME} (copy)`);

    await editor.getByRole("button", { name: "Create environment" }).click();
    await expect(page).toHaveURL(/\/systems\/environments$/, { timeout: NAV });
    await expect(
      page.getByText(`${ENV_NAME} (copy)`, { exact: true }).first(),
    ).toBeVisible({ timeout: NAV });
  });
});
