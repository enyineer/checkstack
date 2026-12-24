import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";

/**
 * Triage capability wording (Problems glossary regression).
 *
 * The triage capabilities and the issues rule are user-visible labels in
 * Settings > Teams and access: an admin meets them in a role's capability
 * matrix, under the group heading for the triage feature. The labels must read
 * with the Problems glossary ("problems"), never the old "issues", while the
 * persisted ids (capability keys, rule ids) stay put. The GROUP HEADING itself
 * must read the feature name ("Triage"), not "Issues": a separate "Problems"
 * group already sits beside it, so an "Issues" heading reintroduces the very
 * word the glossary replaced. This spec pins the labels a reader sees and
 * captures the screen.
 *
 * Data isolation: reads only the built-in role presets, creates nothing.
 */

test.describe.configure({ mode: "serial" });

// Screenshots are captured light-theme at 1440x900.
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const NAV_TIMEOUT = 30_000;

/**
 * `getComputedStyle` reports an opaque color as `rgb(...)`, a translucent one as
 * `rgba(..., a)` with `a < 1`, and a missing one as `transparent`.
 */
function isOpaqueColor(color: string): boolean {
  if (color === "transparent") return false;
  const match = color.match(/^rgba?\(([^)]+)\)$/);
  if (!match) return false;
  const channels = match[1].split(",").map((part) => Number(part.trim()));
  return channels.length === 3 || channels[3] === 1;
}

/**
 * The role editor's capability section is a card on a page with a backdrop:
 * it must paint its own opaque background (the "Opaque surfaces" rule), so
 * the capture never shows the page through it.
 */
async function expectOpaqueSection(page: Page, sectionId: string) {
  const section = page.locator(`#${sectionId}`);
  await expect(section).toBeVisible({ timeout: NAV_TIMEOUT });
  const backgroundColor = await section.evaluate(
    (node) => getComputedStyle(node).backgroundColor,
  );
  expect(isOpaqueColor(backgroundColor)).toBe(true);
}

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
    // capability matrix (the same role editor page an admin edits a custom
    // role on).
    await page.getByRole("button", { name: "Duplicate as custom Viewer" }).click();
    await expect(page).toHaveURL(/\/settings\/access\/role\/new\?from=viewer$/, {
      timeout: NAV_TIMEOUT,
    });
    await expect(
      page.getByRole("heading", { name: "Duplicate Viewer", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    // The capability section is opaque before anything is read or captured.
    await expectOpaqueSection(page, "role-section-capabilities");

    const search = page.getByRole("searchbox", { name: "Search capabilities" });
    await expect(search).toBeVisible({ timeout: NAV_TIMEOUT });
    await search.fill("problem");

    await expect(
      page.getByText("View what needs attention", { exact: true }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(
      page.getByText("Acknowledge problems", { exact: true }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expect(page.getByText("View issues", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Acknowledge issues", { exact: true })).toHaveCount(0);

    // The capability group heading reads the feature name, never "Issues". A
    // separate "Problems" group is right beside it (the problems plugin).
    await expect(page.getByRole("region", { name: "Triage" })).toBeVisible({
      timeout: NAV_TIMEOUT,
    });
    await expect(page.getByRole("region", { name: "Issues" })).toHaveCount(0);

    await page.screenshot({
      path: process.env.SHOTS_DIR
        ? `${process.env.SHOTS_DIR}/settings-capability-problems.png`
        : undefined,
    });
  });
});
