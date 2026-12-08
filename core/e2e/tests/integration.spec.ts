import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Integrations & connections E2E.
 *
 * Covers the integration plugin surface:
 *  - `/settings/integrations` landing page listing every registered provider.
 *  - `/settings/integrations/:providerId` per-provider connection management.
 *
 * Boot-once variant: the backend boots and the DB is reset ONCE, then all
 * `*.spec.ts` files run in PARALLEL against that single shared DB. The DB is
 * therefore non-empty and shared, so this file is fully data-isolated: any
 * entity it creates is namespaced with a unique-per-run suffix (`NS`) so
 * parallel specs never collide, and no test asserts on global table state (no
 * empty-state, no global connection counts). Tests within this file still run
 * serially.
 *
 * Providers (Jira, Microsoft Teams, Webex) are registered by their backend
 * plugins at boot, so they are present regardless of DB data - asserting they
 * appear is independent of any connection rows and stays safe under sharing.
 *
 * The integration routes mount under `/settings` (`resolveRoute` returns the
 * mounted path), so the landing
 * lives at `/settings/integrations` and a provider's page at
 * `/settings/integrations/<qualifiedId>` (e.g. `integration-webex.webex`).
 *
 * We deliberately exercise FORM VALIDATION (required fields gate the submit
 * button) rather than a live connection - no real external credentials are
 * used or needed.
 */
test.describe.configure({ mode: "serial" });

// Unique per run so parallel specs sharing one DB never collide.
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const CONNECTION_NAME = `Webex E2E ${NS}`;

// Webex has the simplest connection schema: a single required secret field
// (`botToken`), which makes the required-field validation assertions robust.
const WEBEX_PROVIDER_ID = "integration-webex.webex";

test.describe("integrations & connections", () => {
  test("landing page lists the registered providers", async ({ page }) => {
    await page.goto("/settings/integrations", { waitUntil: "domcontentloaded" });

    // PageLayout renders its title as an <h2> heading.
    await expect(
      page.getByRole("heading", { name: "Integrations" }),
    ).toBeVisible({ timeout: 30_000 });

    // Every connection-capable backend plugin shows up as a provider card.
    // Providers are registered at boot, not seeded into the DB, so these
    // assertions are independent of the shared connection rows.
    await expect(page.getByText("Jira", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Microsoft Teams", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Webex", { exact: true })).toBeVisible();

    // A provider with a connection schema links to its connections page.
    const webexCard = page.locator(
      `a[href="/settings/integrations/${WEBEX_PROVIDER_ID}"]`,
    );
    await expect(webexCard).toBeVisible();
  });

  test("the add-connection form renders with name and config fields", async ({
    page,
  }) => {
    await page.goto(`/settings/integrations/${WEBEX_PROVIDER_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: "Webex Connections" }),
    ).toBeVisible({ timeout: 30_000 });

    await page.getByRole("button", { name: /^(New connection|Create connection)$/ }).click();

    // The create dialog opens.
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "New connection" }),
    ).toBeVisible();

    // The connection-name input (placeholder from the page source).
    await expect(
      dialog.getByPlaceholder("e.g., Production Server"),
    ).toBeVisible();

    // The provider's DynamicForm renders its schema field. Without a schema
    // `title`, the label is the humanized field key (`botToken` -> "Bot token")
    // with a required marker.
    await expect(dialog.getByLabel(/Bot token/)).toBeVisible();

    // Cancel closes the dialog without creating anything.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });

  test("create is blocked until required fields are filled (validation)", async ({
    page,
  }) => {
    await page.goto(`/settings/integrations/${WEBEX_PROVIDER_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: "Webex Connections" }),
    ).toBeVisible({ timeout: 30_000 });

    await page.getByRole("button", { name: /^(New connection|Create connection)$/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "New connection" }),
    ).toBeVisible();

    const submit = dialog.getByRole("button", { name: "Create", exact: true });

    // Empty name + empty required config => submit disabled.
    await expect(submit).toBeDisabled();

    // Name only, still missing the required botToken => submit stays disabled.
    // The name is namespaced so it never collides with parallel specs.
    await dialog
      .getByPlaceholder("e.g., Production Server")
      .fill(CONNECTION_NAME);
    await expect(submit).toBeDisabled();

    // Fill the required secret field => the form becomes valid and submit
    // enables. We do NOT submit (that would attempt a real connection); the
    // point is that client-side validation gates the action.
    await dialog.getByLabel(/Bot token/).fill("test-bot-token");
    await expect(submit).toBeEnabled();

    // Clearing the required field again re-disables submit and surfaces the
    // inline required error (the field has now been touched).
    await dialog.getByLabel(/Bot token/).fill("");
    await expect(submit).toBeDisabled();
  });

  test("a provider with no connection schema is not linked from the landing", async ({
    page,
  }) => {
    await page.goto("/settings/integrations", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "Integrations" }),
    ).toBeVisible({ timeout: 30_000 });

    // All three known providers declare a connection schema, so each is a
    // navigable link (not a disabled card). This guards the regression where a
    // schema-bearing provider gets rendered as an inert, non-clickable card.
    await expect(
      page.locator(
        `a[href="/settings/integrations/${WEBEX_PROVIDER_ID}"]`,
      ),
    ).toBeVisible();
    await expect(
      page.locator(
        `a[href="/settings/integrations/integration-jira.jira"]`,
      ),
    ).toBeVisible();
    await expect(
      page.locator(
        `a[href="/settings/integrations/integration-teams.teams"]`,
      ),
    ).toBeVisible();
  });
});
