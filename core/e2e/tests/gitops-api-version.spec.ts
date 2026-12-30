import path from "node:path";
import type { Page } from "@playwright/test";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * The GitOps kind registry advertises the CURRENT manifest apiVersion,
 * `checkstack.dev/v1`, everywhere an operator or an agent reads it: the kind
 * page's apiVersion badge, the copyable YAML examples, and the Validate YAML
 * panel's placeholder. The old alpha spelling must not appear.
 *
 * Read-only; runs in the `chromium` project as the admin.
 */

const NAV_TIMEOUT = 15_000;

/** A kind detail choice (a segmented control: the page's tab row is the section tabs). */
const kindDetailTab = (page: Page, name: string) =>
  page.getByRole("radiogroup", { name: "Kind details" }).getByRole("radio", { name, exact: true });

// The light theme comes from the browser: the choice in Appearance is stored for
// the admin all specs share, and would switch the theme under a parallel spec.
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

/** Where a screenshot goes when SHOTS_DIR is set (CI leaves it unset). */
function shotPath(name: string): string | undefined {
  return process.env.SHOTS_DIR ? path.join(process.env.SHOTS_DIR, name) : undefined;
}

test.describe("GitOps manifests advertise apiVersion v1", () => {
  test("kind page, examples and validate panel all write checkstack.dev/v1", async ({
    page,
  }) => {
    // The kind page shows the apiVersion badge as v1, never the alias.
    await page.goto("/settings/developer/kind-registry?kind=System");
    await expect(
      page.getByRole("heading", { name: "System", level: 3, exact: true }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(
      page.getByText("checkstack.dev/v1", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      page.getByText("checkstack.dev/v1alpha1", { exact: true }),
    ).toHaveCount(0);
    await page.screenshot({ path: shotPath("gitops-kind-v1-badge.png") });

    // The YAML examples write v1.
    await kindDetailTab(page, "Examples").click();
    await expect(page).toHaveURL(/tab=examples/);
    await expect(
      page.getByText(/apiVersion: checkstack\.dev\/v1\b/).first(),
    ).toBeVisible();
    await expect(page.getByText(/checkstack\.dev\/v1alpha1/)).toHaveCount(0);
    await page.screenshot({ path: shotPath("gitops-kind-v1-example.png") });

    // The Validate YAML panel's placeholder writes v1.
    await page.goto("/settings/developer/kind-registry?view=validate");
    const textarea = page.getByRole("textbox", { name: "Manifest YAML" });
    await expect(textarea).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(textarea).toHaveAttribute(
      "placeholder",
      /^apiVersion: checkstack\.dev\/v1\n/,
    );
    await page.screenshot({
      path: shotPath("gitops-validate-v1-placeholder.png"),
    });
  });
});
