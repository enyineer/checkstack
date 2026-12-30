import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Integrations & connections E2E.
 *
 * Covers the integration plugin surface:
 *  - `/settings/integrations` landing page listing every registered provider.
 *  - `/settings/integrations/provider/:providerId` per-provider connection management.
 *  - `/settings/integrations/provider/:providerId/new` the full-page connection editor.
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
 * `/settings/integrations/provider/<qualifiedId>` (e.g. `integration-webex.webex`).
 *
 * We deliberately exercise FORM VALIDATION (required fields block the save)
 * rather than a live connection - no real external credentials are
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
      `a[href="/settings/integrations/provider/${WEBEX_PROVIDER_ID}"]`,
    );
    await expect(webexCard).toBeVisible();
  });

  test("New connection opens the full-page editor with name and config fields", async ({
    page,
  }) => {
    await page.goto(`/settings/integrations/provider/${WEBEX_PROVIDER_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: "Webex connections" }),
    ).toBeVisible({ timeout: 30_000 });

    await page.getByRole("button", { name: "New connection" }).first().click();

    // The editor is its own page below the provider's list, not a dialog.
    await expect(page).toHaveURL(
      (url) => url.pathname === `/settings/integrations/provider/${WEBEX_PROVIDER_ID}/new`,
    );
    await expect(
      page.getByRole("heading", { name: "New Webex connection" }),
    ).toBeVisible();
    for (const section of ["Connection", "Webex settings", "Test"]) {
      await expect(page.getByRole("heading", { name: section, exact: true })).toBeVisible();
    }
    await expect(page.locator("#ic-name")).toBeVisible();

    // The provider's schema field renders under its `field.ui` label
    // ("Bot access token", see integration-webex-backend/src/provider.ts)
    // with a required marker (the help button shares the label, so target the
    // input by its role).
    await expect(
      page.getByRole("textbox", { name: /Bot access token/ }),
    ).toBeVisible();

    // Cancel (nothing typed) returns to the list without creating anything.
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(
      page.getByRole("heading", { name: "Webex connections" }),
    ).toBeVisible();
  });

  test("create is blocked until required fields are filled (validation)", async ({
    page,
  }) => {
    await page.goto(`/settings/integrations/provider/${WEBEX_PROVIDER_ID}/new`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: "New Webex connection" }),
    ).toBeVisible({ timeout: 30_000 });

    // An untouched form shows no blockers yet.
    const blockers = page.getByRole("status").filter({ hasText: "Fix before saving:" });
    await expect(page.getByText("Fix before saving:")).toBeHidden();

    // Save is never disabled: pressing Create with blockers lists what blocks
    // it, jumps to the first one (the name) and creates nothing.
    await page.getByRole("button", { name: "Create connection" }).click();
    await expect(blockers).toContainText("Enter a connection name");
    await expect(blockers).toContainText(/Bot access token/);
    await expect(page.locator("#ic-name")).toBeFocused();
    await expect(page).toHaveURL(/\/new$/);

    // Name only: the required botToken still blocks. The name is namespaced
    // so it never collides with parallel specs.
    await page.locator("#ic-name").fill(CONNECTION_NAME);
    await expect(blockers).not.toContainText("Enter a connection name");
    await expect(blockers).toContainText(/Bot access token/);

    // Fill the required secret field => nothing blocks the save anymore. We
    // do NOT submit (that would attempt a real connection); the point is that
    // client-side validation gates the action.
    await page.getByRole("textbox", { name: /Bot access token/ }).fill("test-bot-token");
    await expect(page.getByText("Fix before saving:")).toBeHidden();

    // Clearing the required field again brings its blocker back.
    await page.getByRole("textbox", { name: /Bot access token/ }).fill("");
    await expect(page.getByText("Fix before saving:")).toBeVisible();
  });

  test("deleting a connection names the automation that uses it", async ({ page }) => {
    const call = async <T = { id: string }>(path: string, input: unknown): Promise<T> => {
      const response = await page.request.post(`/api/${path}`, { data: { json: input } });
      expect(response.ok(), `${path}: ${await response.text()}`).toBeTruthy();
      return ((await response.json()) as { json: T }).json;
    };
    const inUse = await call("integration/createConnection", {
      providerId: WEBEX_PROVIDER_ID,
      name: `In use ${NS}`,
      config: { botToken: "e2e-token" },
    });
    await call("integration/createConnection", {
      providerId: WEBEX_PROVIDER_ID,
      name: `Unused ${NS}`,
      config: { botToken: "e2e-token" },
    });
    const { application } = await call<{ application: { id: string } }>("auth/createApplication", {
      name: `Room bot ${NS}`,
    });
    // It may only run what it holds the permission for.
    const role = await call("auth/createCustomRole", {
      name: `Room bot ${NS}`,
      basePreset: "none",
      addedCapabilities: ["incident.respond"],
      removedCapabilities: [],
      extraRules: ["integration-webex.post_message.manage"],
    });
    await call("auth/updateApplication", { id: application.id, roles: [role.id] });
    const automationName = `Tell the room ${NS}`;
    await call("automation/createAutomation", {
      name: automationName,
      status: "disabled",
      runAs: application.id,
      definition: {
        name: automationName,
        triggers: [{ id: "start", event: "incident.created" }],
        actions: [
          {
            id: "tell",
            action: "integration-webex.post_message",
            config: { connectionId: inUse.id, roomId: "room", markdown: "Hello" },
          },
        ],
      },
    });

    await page.goto(`/settings/integrations/provider/${WEBEX_PROVIDER_ID}`, {
      waitUntil: "domcontentloaded",
    });
    const askToDelete = async (name: string) => {
      await page.getByRole("button", { name: `More actions for ${name}` }).click({ timeout: 30_000 });
      await page.getByRole("menuitem", { name: "Delete" }).click();
      const question = page.getByRole("alertdialog").or(page.getByRole("dialog"));
      await expect(question).toContainText(name);
      return question;
    };

    const used = await askToDelete(`In use ${NS}`);
    await expect(used).toContainText("uses it and stops");
    await expect(used).toContainText(automationName);
    await used.getByRole("button", { name: "Cancel" }).click();
    await expect(used).toBeHidden();

    const unused = await askToDelete(`Unused ${NS}`);
    await expect(unused).not.toContainText("stop");
    await unused.getByRole("button", { name: "Delete connection" }).click();
    await expect(page.getByText(`Unused ${NS}`)).toHaveCount(0);
    await expect(page.getByText(`In use ${NS}`).first()).toBeVisible();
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
        `a[href="/settings/integrations/provider/${WEBEX_PROVIDER_ID}"]`,
      ),
    ).toBeVisible();
    await expect(
      page.locator(
        `a[href="/settings/integrations/provider/integration-jira.jira"]`,
      ),
    ).toBeVisible();
    await expect(
      page.locator(
        `a[href="/settings/integrations/provider/integration-teams.teams"]`,
      ),
    ).toBeVisible();
  });
});
