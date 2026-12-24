import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Authenticated E2E for the Script Packages admin area (run as admin).
 *
 * Two settings pages, both gated on dedicated admin permissions:
 *  - `/settings/script-packages` (nav "Script packages") - the allowlist + install
 *    state + advanced registry/storage/audit config. Gated on
 *    `script-packages.manage`.
 *  - `/settings/script-packages/sandbox` (the "Sandbox" tab of Script packages) - the single global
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
 * asserts on global table state (no "empty allowlist", no clean-audit baseline,
 * which other parallel specs could invalidate), and the only value it writes
 * (a sandbox resource cap) is namespaced via `NS`. Tests within this file still
 * run serially.
 */
test.describe.configure({ mode: "serial" });

// Unique per run so parallel specs sharing one DB never collide.
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;

// A small, deterministic CPU-time value (in minutes, the field's unit for the
// default 1m cap) derived from NS so the sandbox save is a real round-trip
// (not a no-op) without colliding with other runs.
const CPU_MINUTES = 2 + (Number.parseInt(NS.slice(0, 4), 36) % 8);

const NAV_TIMEOUT = 30_000;

test.describe("Script Packages settings", () => {
  test("renders the install-state, allowlist and audit cards", async ({
    page,
  }) => {
    await page.goto("/settings/script-packages", { timeout: NAV_TIMEOUT });

    // PageLayout renders the page title as an <h2>. The title ("Script
    // packages") differs from the nav label ("Script packages").
    await expect(
      page.getByRole("heading", { name: "Script packages", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    // The install-state card is always present.
    await expect(
      page.getByRole("heading", { name: "Install state" }),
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

    // The vulnerability-audit card is present. We do NOT assert the clean
    // baseline ("No known vulnerabilities ...") for the same reason: it
    // depends on the globally installed tree, which is shared.
    await expect(
      page.getByRole("heading", { name: "Vulnerability audit" }),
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

  test("the Advanced section exposes the registry-URL config", async ({
    page,
  }) => {
    await page.goto("/settings/script-packages", { timeout: NAV_TIMEOUT });

    // The Advanced card holds a collapsed accordion; open "Registry & storage".
    await expect(
      page.getByRole("heading", { name: "Advanced" }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await page
      .getByRole("button", { name: "Registry & storage" })
      .click();

    // The registry-URL field is revealed and pre-seeded from the resolved
    // config (the default registry). Saving requires a non-empty URL.
    const registryUrl = page.getByLabel("Registry URL");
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
});

test.describe("Script Sandbox settings", () => {
  test("renders the global policy editor with its key controls", async ({
    page,
  }) => {
    await page.goto("/settings/script-packages/sandbox", { timeout: NAV_TIMEOUT });

    // The sandbox is the "Sandbox" section of the Script packages settings
    // page: the page title is the <h2>, the section is the selected tab.
    await expect(
      page.getByRole("heading", { name: "Script packages", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("tab", { name: "Sandbox", exact: true }),
    ).toHaveAttribute("aria-selected", "true");

    // The four policy section cards.
    await expect(
      page.getByRole("heading", { name: "Global policy" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Network egress" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Filesystem and privilege" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Resource caps" }),
    ).toBeVisible();

    // The sandbox-enabled switch and the save action are present.
    await expect(
      page.getByRole("switch", { name: "Sandbox enabled" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Save changes" }),
    ).toBeVisible();
  });

  test("the destinations field shows only for the allowlist network mode", async ({
    page,
  }) => {
    await page.goto("/settings/script-packages/sandbox", { timeout: NAV_TIMEOUT });

    // The policy is secure by default: an allowlist (empty = no egress), so
    // the destinations field shows. Nothing is saved here, so the shared
    // global policy is left as it is.
    const mode = page.getByRole("combobox", { name: "Mode", exact: true });
    const allowList = page.getByLabel("Allowed destinations", { exact: true });
    await expect(mode).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(mode).toContainText("Allowlist");
    await expect(allowList).toBeVisible();

    // Deny (loopback only) has no destinations to list: the field hides.
    await mode.click();
    await page.getByRole("option", { name: /^Deny/ }).click();
    await expect(mode).toContainText("Deny");
    await expect(allowList).toHaveCount(0);

    // Back to the allowlist: the destinations field shows again.
    await mode.click();
    await page.getByRole("option", { name: /^Allowlist/ }).click();
    await expect(allowList).toBeVisible();
  });

  test("saving the policy surfaces the success confirmation", async ({
    page,
  }) => {
    await page.goto("/settings/script-packages/sandbox", { timeout: NAV_TIMEOUT });

    await expect(
      page.getByRole("heading", { name: "Global policy" }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    // Set a benign, valid resource cap so the save is a real round-trip and the
    // value is unique per run (avoids a no-op being indistinguishable).
    const cpu = page.getByRole("spinbutton", { name: "CPU time" });
    await cpu.fill(String(CPU_MINUTES));

    await page.getByRole("button", { name: "Save changes" }).click();

    // The success Alert confirms the cluster-wide policy was persisted.
    await expect(
      page.getByRole("heading", { name: "Saved" }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(
      page.getByText(/script sandbox policy was updated/i),
    ).toBeVisible();
  });
});
