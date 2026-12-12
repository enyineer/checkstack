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
 * A dialog animates its opacity 0 -> 1 as it opens
 * (`data-[state=open]:fade-in-0`), so a screenshot taken mid-animation shows
 * the page through a see-through dialog. Wait for the computed opacity to
 * reach 1, then assert the surface is BOTH fully opaque AND painted with an
 * opaque background (the "Opaque surfaces" rule): a transparent dialog surface
 * can never pass unnoticed, and the capture is never taken mid-animation.
 */
async function expectSettledOpaqueDialog(page: Page) {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: NAV_TIMEOUT });
  await page.waitForFunction(
    () => {
      const node = document.querySelector('[role="dialog"]');
      return node !== null && getComputedStyle(node).opacity === "1";
    },
    undefined,
    { timeout: NAV_TIMEOUT },
  );
  const { opacity, backgroundColor } = await dialog.evaluate((node) => {
    const style = getComputedStyle(node);
    return { opacity: style.opacity, backgroundColor: style.backgroundColor };
  });
  expect(opacity).toBe("1");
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
    // capability matrix (the same dialog an admin edits a custom role in).
    await page.getByRole("button", { name: "Duplicate as custom Viewer" }).click();

    // The dialog is fully open and opaque before anything is read or captured.
    await expectSettledOpaqueDialog(page);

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
