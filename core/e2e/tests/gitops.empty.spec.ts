import type { Page } from "@playwright/test";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * GitOps & kind registry.
 *
 * Empty-state spec: it fundamentally asserts the PRISTINE "no Git providers
 * configured" onboarding state (and the admin-only "Connect a Git repository" CTA that
 * only renders in that empty state). Under the boot-once model the shared DB is
 * non-empty, so this file runs in the `empty-state` project (pristine DB, before
 * any data spec) - hence the `.empty.spec.ts` name. It creates NOTHING, leaving
 * the DB pristine through the phase.
 *
 * The kind registry surface asserts a globally NON-empty registry, which is safe
 * regardless of DB state: plugins register their kinds during startup, not as
 * data. All tests are read-only (no mutations); we still run serial.
 */
/** A kind detail choice (a segmented control: the page's tab row is the section tabs). */
const kindDetailTab = (page: Page, name: string) =>
  page.getByRole("radiogroup", { name: "Kind details" }).getByRole("radio", { name, exact: true });

test.describe.configure({ mode: "serial" });

test.describe("GitOps & kind registry", () => {
  test("providers page renders with the empty 'no providers' state", async ({
    page,
  }) => {
    await page.goto("/settings/gitops");

    // PageLayout renders the title as a heading.
    await expect(
      page.getByRole("heading", { name: "GitOps" }),
    ).toBeVisible({ timeout: 15_000 });

    // The Providers tab is active by default and shows the Git Providers card.
    await expect(
      page.getByRole("heading", { name: "Git providers" }),
    ).toBeVisible();

    // Fresh DB => no providers => the onboarding empty state.
    await expect(
      page.getByText("Manage Checkstack from a Git repository"),
    ).toBeVisible();
    await expect(
      page.getByText(/keep your systems, groups and health checks in files in Git/i),
    ).toBeVisible();

    // Must not be the catch-all 404.
    await expect(page.locator("body")).not.toContainText("Page not found");
  });

  test("admin sees the 'Connect a Git repository' onboarding action", async ({
    page,
  }) => {
    await page.goto("/settings/gitops");

    await expect(
      page.getByRole("heading", { name: "GitOps" }),
    ).toBeVisible({ timeout: 15_000 });

    // The empty state surfaces a primary CTA for admins (canManage).
    await expect(
      page.getByRole("button", { name: "Connect a Git repository" }),
    ).toBeVisible();
  });

  test("Connect a Git repository opens the full-page provider editor", async ({
    page,
  }) => {
    await page.goto("/settings/gitops");
    await page
      .getByRole("button", { name: "Connect a Git repository" })
      .click({ timeout: 15_000 });

    // The editor is its own page, not a dialog.
    await expect(page).toHaveURL(/\/settings\/gitops\/provider\/new$/);
    await expect(
      page.getByRole("heading", { name: "Add provider" }),
    ).toBeVisible();
    // Pick GitHub explicitly: the first installed type (e.g. Backstage) is
    // preselected, so the default depends on which plugins are loaded.
    const github = page.getByRole("radio", { name: /GitHub/ });
    await github.click();
    await expect(github).toHaveAttribute("aria-checked", "true");
    // The type's form sections each get a card.
    for (const section of ["Provider type", "Repository", "Access", "Sync"]) {
      await expect(page.getByRole("heading", { name: section })).toBeVisible();
    }
    // A blank target blocks the save: Save jumps to it instead of saving.
    await expect(page.getByText("Fix before saving:")).toBeHidden();
    await page.getByRole("button", { name: "Add provider", exact: true }).click();
    await expect(page.getByText("Fix before saving:")).toBeVisible();
    await expect(page.locator("#gp-field-target")).toBeFocused();

    // Cancel (nothing typed) returns to the providers list without asking.
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page).toHaveURL(/\/settings\/gitops\/providers$/);
  });

  test("providers page exposes Providers and Sync status tabs; secrets moved to Settings > Secrets", async ({
    page,
  }) => {
    await page.goto("/settings/gitops");

    await expect(
      page.getByRole("heading", { name: "GitOps" }),
    ).toBeVisible({ timeout: 15_000 });

    // The settings shell renders one tab per section of the GitOps page.
    await expect(page.getByRole("tab", { name: "Providers" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Sync status" })).toBeVisible();
    // GitOps secrets are managed on Settings > Secrets now, not in a tab here.
    await expect(page.getByRole("tab", { name: "Secrets" })).toHaveCount(0);

    // The old Secrets tab URL lands on Settings > Secrets filtered to GitOps.
    await page.goto("/gitops/secrets");
    await expect(page).toHaveURL(/\/settings\/secrets\?usedBy=gitops$/, {
      timeout: 15_000,
    });
    await expect(
      page.getByRole("heading", { name: "Secrets", level: 1 }).first(),
    ).toBeVisible();
  });

  test("kind registry page lists registered entity kinds", async ({ page }) => {
    // The kind registry is a section of Settings > Developer tools.
    await page.goto("/settings/developer/kind-registry");

    await expect(
      page.getByRole("heading", { name: "Developer tools", level: 1 }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole("tab", { name: "Kind registry" }),
    ).toHaveAttribute("aria-selected", "true");

    // Plugins register kinds during startup, so the registry must NOT show the
    // "no entity kinds are registered" empty state, and must NOT 404. At least
    // one kind card (e.g. the catalog System kind) is rendered.
    await expect(
      page.getByText(/No entity kinds are registered/i),
    ).toHaveCount(0);
    await expect(
      page.getByText(/Error Loading Kind Registry/i),
    ).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("Page not found");

    // The registry opens on the overview and offers the registered kinds in a
    // page picker (or the side nav on wide containers). The catalog System kind
    // is always registered.
    await expect(
      page.getByRole("combobox", { name: "Choose a page or kind" })
        .or(page.getByRole("navigation", { name: "Kinds" })),
    ).toBeVisible();

    // Deep link to one kind: its page shows the kind name as a heading and the
    // About / Fields / Examples tabs.
    await page.goto("/settings/developer/kind-registry?kind=System");
    await expect(
      page.getByRole("heading", { name: "System", level: 3, exact: true }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(kindDetailTab(page, "Fields")).toBeVisible();
    await expect(kindDetailTab(page, "Examples")).toBeVisible();
  });

  test("a kind page shows its YAML example on the Examples tab", async ({ page }) => {
    await page.goto("/settings/developer/kind-registry?kind=System");

    await expect(
      page.getByRole("heading", { name: "System", level: 3, exact: true }),
    ).toBeVisible({ timeout: 15_000 });

    await kindDetailTab(page, "Examples").click();
    await expect(page).toHaveURL(/tab=examples/);

    // The minimal example is always rendered as a copyable YAML block.
    await expect(
      page.getByRole("heading", { name: "Minimal", level: 4 }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Copy Minimal System example/i }),
    ).toBeVisible();
  });
});
