import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import { ADMIN_STORAGE_STATE } from "./support/auth";

/**
 * Authenticated E2E for the Script Packages admin area (run as admin).
 *
 * Two settings pages, both gated on dedicated admin permissions:
 *  - `/settings/script-packages` (nav "Script packages") - the allowlist + install
 *    state + advanced registry/storage/audit config. Gated on
 *    `script-packages.manage`.
 *  - `/settings/script-packages/sandbox` (the "Script safety" tab of Script packages) - the single global
 *    script-sandbox policy editor. Gated on `script-sandbox.manage`.
 *
 * Scope deliberately avoids the "Add package" happy path: that flow proxies a
 * live npm registry search + version resolution and kicks off a real install,
 * none of which is deterministic in the e2e environment. Instead it covers the
 * deterministic, high-value surface: page rendering, the install-state &
 * allowlist cards, the purely client-side pinned-version validation (mirrors
 * the backend `PackageVersionSchema`), the sandbox editor's key controls, and a
 * sandbox policy save round-trip.
 *
 * Boot-once variant: the backend boots and the DB is reset ONCE, then all
 * boot-once specs run in PARALLEL against that single shared DB. The DB is
 * therefore non-empty and shared, so this file is fully data-isolated: it never
 * asserts on global table state (no "nothing allowed yet", no clean security
 * check, which other parallel specs could invalidate). It allows one package of
 * its own (`NS`), because without any the page shows its first step only. Tests within this file still
 * run serially.
 */
test.describe.configure({ mode: "serial" });

// Unique per run so parallel specs sharing one DB never collide.
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;

const NAV_TIMEOUT = 30_000;

/** Allowed, never installed: the name does not exist in any registry. */
const PACKAGE = `checkstack-e2e-${NS}`;

test.describe("Script Packages settings", () => {
  test.beforeAll(async ({ browser, baseURL }) => {
    const admin = await browser.newContext({
      storageState: ADMIN_STORAGE_STATE,
      ...(baseURL === undefined ? {} : { baseURL }),
    });
    const added = await admin.request.post("/api/script-packages/addPackage", {
      data: { json: { name: PACKAGE, version: "1.0.0" } },
    });
    expect(added.ok(), await added.text()).toBeTruthy();
    await admin.close();
  });
  test.afterAll(async ({ browser, baseURL }) => {
    const admin = await browser.newContext({
      storageState: ADMIN_STORAGE_STATE,
      ...(baseURL === undefined ? {} : { baseURL }),
    });
    await admin.request.post("/api/script-packages/removePackage", {
      data: { json: { name: PACKAGE } },
    });
    await admin.close();
  });

  test("shows what is installed first, then the allowed packages and the security check", async ({
    page,
  }) => {
    await page.goto("/settings/script-packages", { timeout: NAV_TIMEOUT });

    // PageLayout renders the page title as an <h2>. The title ("Script
    // packages") differs from the nav label ("Script packages").
    await expect(
      page.getByRole("heading", { name: "Script packages", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    await expect(
      page.getByRole("heading", { name: "Installed", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Install now" }),
    ).toBeVisible();

    // The allowlist card is present. We do NOT assert its empty state: the DB
    // is shared and non-empty, so other parallel specs may have populated the
    // allowlist - asserting "No packages yet" would be flaky.
    await expect(
      page.getByRole("heading", { name: "Allowed packages" }),
    ).toBeVisible();

    // Its result depends on the installed packages, which are shared.
    await expect(
      page.getByRole("heading", { name: "Security check" }),
    ).toBeVisible();
  });

  test("Add is disabled until a name and a valid pinned version are present", async ({
    page,
  }) => {
    await page.goto("/settings/script-packages", { timeout: NAV_TIMEOUT });

    const addButton = page.getByRole("button", { name: "Add", exact: true });
    await expect(addButton).toBeVisible({ timeout: NAV_TIMEOUT });
    // Both name and a valid pinned version are required: empty -> disabled.
    await expect(addButton).toBeDisabled();

    // A name alone keeps it disabled (version still missing). Use a short name
    // (< 2 chars) so the backend-proxied search popover never opens.
    await page.getByLabel("Package", { exact: true }).fill("a");
    await expect(addButton).toBeDisabled();

    // A range/non-exact version is rejected inline (mirrors PackageVersionSchema),
    // and the inline rule text is surfaced next to the Add button.
    await page.getByLabel("Version").fill("^1.0.0");
    await expect(
      page.getByText("Version must be exact (e.g. 4.17.21), not a range"),
    ).toBeVisible();
    await expect(addButton).toBeDisabled();

    // An exact semver clears the inline error and enables Add.
    await page.getByLabel("Version").fill("1.0.0");
    await expect(
      page.getByText("Version must be exact (e.g. 4.17.21), not a range"),
    ).toHaveCount(0);
    await expect(addButton).toBeEnabled();
  });

  test("more settings hold the npm registry", async ({
    page,
  }) => {
    await page.goto("/settings/script-packages", { timeout: NAV_TIMEOUT });

    await expect(
      page.getByRole("heading", { name: "More settings" }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await page
      .getByRole("button", { name: "npm registry" })
      .click();

    // The registry-URL field is revealed and pre-seeded from the resolved
    // config (the default registry). Saving requires a non-empty URL.
    const registryUrl = page.getByLabel("Address", { exact: true });
    await expect(registryUrl).toBeVisible();
    await expect(registryUrl).not.toHaveValue("");

    // Nothing is edited yet, so saving is off. An emptied URL cannot be saved;
    // a changed one can.
    await expect(
      page.getByRole("button", { name: "No changes" }).first(),
    ).toBeDisabled();
    await registryUrl.fill("");
    const saveChanges = page.getByRole("button", { name: "Save changes" });
    await expect(saveChanges).toBeDisabled();
    await registryUrl.fill("https://registry.example.test/");
    await expect(saveChanges).toBeEnabled();
  });

  test("the package search fits a phone", async ({ page }) => {
    const name = "@example-company/a-package-with-quite-a-long-name";
    await page.route("**/api/script-packages/v1/searchPackages", (route) =>
      route.fulfill({
        json: { json: { items: [{ name, version: "1.2.3", description: "Helpers" }] }, meta: [] },
      }),
    );
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/settings/script-packages", { timeout: NAV_TIMEOUT });
      const field = page.getByLabel("Package", { exact: true });
      await expect(field).toBeVisible({ timeout: NAV_TIMEOUT });
      await field.click();
      await field.pressSequentially("example");
      const option = page.getByRole("option", { name: new RegExp(name) });
      await expect(option).toBeVisible();
      // The menu animates in; measure it once it stands still.
      const list = page.locator("[data-radix-popper-content-wrapper]");
      await expect
        .poll(async () => {
          const [fieldBox, listBox] = [await field.boundingBox(), await list.boundingBox()];
          return Math.abs((fieldBox?.width ?? 0) - (listBox?.width ?? 0)) <= 4;
        })
        .toBe(true);
      const box = await list.boundingBox();
      // Nearly the whole screen, so names are readable, and nothing outside it.
      expect(box!.width).toBeGreaterThan(width * 0.7);
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
  });
});

test.describe("Script safety settings", () => {
  test("renders the global policy editor with its key controls", async ({
    page,
  }) => {
    await page.goto("/settings/script-packages/sandbox", { timeout: NAV_TIMEOUT });

    // "Script safety" is a section of the Script packages settings
    // page: the page title is the <h2>, the section is the selected tab.
    await expect(
      page.getByRole("heading", { name: "Script packages", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("tab", { name: "Script safety", exact: true }),
    ).toHaveAttribute("aria-selected", "true");

    // The four policy section cards.
    await expect(
      page.getByRole("heading", { name: "Protection", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Network", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Files and rights" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Limits" }),
    ).toBeVisible();

    // The sandbox-enabled switch and the save action are present.
    await expect(
      page.getByRole("switch", { name: "Protect the server from scripts" }),
    ).toBeVisible();
    // Nothing is edited yet, so there is nothing to save.
    await expect(
      page.getByRole("button", { name: "No changes" }),
    ).toBeDisabled();
  });

  test("the addresses show only when some addresses are allowed", async ({
    page,
  }) => {
    await page.goto("/settings/script-packages/sandbox", { timeout: NAV_TIMEOUT });

    // The policy is secure by default: an allowlist (empty = no egress), so
    // the destinations field shows. Nothing is saved here, so the shared
    // global policy is left as it is.
    const mode = page.getByRole("combobox", { name: "Network access", exact: true });
    const allowList = page.getByLabel("Allowed addresses", { exact: true });
    await expect(mode).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(mode).toContainText("Only the addresses you list");
    await expect(allowList).toBeVisible();

    // Deny (loopback only) has no destinations to list: the field hides.
    await mode.click();
    await page.getByRole("option", { name: /^No addresses/ }).click();
    await expect(mode).toContainText("No addresses");
    await expect(allowList).toHaveCount(0);

    // Back to the allowlist: the destinations field shows again.
    await mode.click();
    await page.getByRole("option", { name: /^Only the addresses you list/ }).click();
    await expect(allowList).toBeVisible();
  });

  test("saving the policy surfaces the success confirmation", async ({
    page,
  }) => {
    await page.goto("/settings/script-packages/sandbox", { timeout: NAV_TIMEOUT });

    await expect(
      page.getByRole("heading", { name: "Protection", exact: true }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    // Another harmless value than the stored one, so there is something to save
    // on every run and on a retry.
    const cpu = page.getByRole("spinbutton", { name: "Processor time" });
    await cpu.fill((await cpu.inputValue()) === "2" ? "3" : "2");

    await page.getByRole("button", { name: "Save changes" }).click();

    await expect(
      page.getByText(/Every server and every connected satellite uses them now/),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
  });
});
