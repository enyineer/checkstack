import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * GitOps & kind registry.
 *
 * Empty-state spec: it fundamentally asserts the PRISTINE "no Git providers
 * configured" onboarding state (and the admin-only "Add Git provider" CTA that
 * only renders in that empty state). Under the boot-once model the shared DB is
 * non-empty, so this file runs in the `empty-state` project (pristine DB, before
 * any data spec) - hence the `.empty.spec.ts` name. It creates NOTHING, leaving
 * the DB pristine through the phase.
 *
 * The kind registry surface asserts a globally NON-empty registry, which is safe
 * regardless of DB state: plugins register their kinds during startup, not as
 * data. All tests are read-only (no mutations); we still run serial.
 */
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
      page.getByRole("heading", { name: "Git Providers" }),
    ).toBeVisible();

    // Fresh DB => no providers => the onboarding empty state.
    await expect(page.getByText("No providers configured")).toBeVisible();
    await expect(
      page.getByText(
        /keep your Checkstack infrastructure .* in a Git repository/i,
      ),
    ).toBeVisible();

    // Must not be the catch-all 404.
    await expect(page.locator("body")).not.toContainText("Route not found");
  });

  test("admin sees the 'Add Git provider' onboarding action", async ({
    page,
  }) => {
    await page.goto("/settings/gitops");

    await expect(
      page.getByRole("heading", { name: "GitOps" }),
    ).toBeVisible({ timeout: 15_000 });

    // The empty state surfaces a primary CTA for admins (canManage).
    await expect(
      page.getByRole("button", { name: "Add Git provider" }),
    ).toBeVisible();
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
      page.getByRole("heading", { name: "Secrets", level: 2 }).first(),
    ).toBeVisible();
  });

  test("kind registry page lists registered entity kinds", async ({ page }) => {
    // The kind registry is a section of Settings > Developer tools.
    await page.goto("/settings/developer/kind-registry");

    await expect(
      page.getByRole("heading", { name: "Developer tools", level: 2 }),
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
    await expect(page.locator("body")).not.toContainText("Route not found");

    // Kind cards render their kind name as a card title; at least one is visible.
    await expect(
      page.getByText(/Entity kind with \d+ base properties/).first(),
    ).toBeVisible();
  });

  test("a kind card expands to reveal its YAML example", async ({ page }) => {
    await page.goto("/settings/developer/kind-registry");

    await expect(
      page.getByRole("heading", { name: "Developer tools", level: 2 }),
    ).toBeVisible({ timeout: 15_000 });

    // Expand the first kind card by clicking its description header.
    const firstCardHeader = page
      .getByText(/Entity kind with \d+ base properties/)
      .first();
    await firstCardHeader.click();

    // The expanded card shows the YAML example section heading.
    await expect(
      page.getByRole("heading", { name: "YAML Example" }),
    ).toBeVisible();
  });
});
