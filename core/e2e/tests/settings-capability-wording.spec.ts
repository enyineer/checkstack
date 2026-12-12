import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Triage capability wording (Problems glossary regression).
 *
 * The triage capabilities and the issues rule are user-visible labels in
 * Settings > Teams and access: an admin meets them in a role's capability
 * matrix. They must read with the Problems glossary ("problems"), never the
 * old "issues", while the persisted ids (capability keys, rule ids) stay put.
 * This spec pins the labels a reader actually sees, and captures the screen.
 *
 * Data isolation: reads only the built-in role presets, creates nothing.
 */

test.describe.configure({ mode: "serial" });

// Screenshots are captured light-theme at 1440x900.
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const NAV_TIMEOUT = 30_000;

test.describe("triage capability wording", () => {
  test("the role capability matrix words the triage capabilities as problems", async ({
    page,
  }) => {
    await page.goto("/settings/access", { timeout: NAV_TIMEOUT });
    await expect(
      page.getByRole("heading", { name: "Teams and access", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await page.getByRole("tab", { name: "Roles", exact: true }).click();

    // A built-in preset is read-only, so duplicate it to open the full
    // capability matrix (the same dialog an admin edits a custom role in).
    await page.getByRole("button", { name: "Duplicate as custom Viewer" }).click();

    const search = page.getByPlaceholder("Search by task, e.g. acknowledge");
    await expect(search).toBeVisible({ timeout: NAV_TIMEOUT });
    await search.fill("problem");

    await expect(
      page.getByText("View problems", { exact: true }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(
      page.getByText("Acknowledge problems", { exact: true }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(page.getByText("View issues", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Acknowledge issues", { exact: true })).toHaveCount(0);

    await page.screenshot({
      path: process.env.SHOTS_DIR
        ? `${process.env.SHOTS_DIR}/settings-capability-problems.png`
        : undefined,
    });
  });
});
