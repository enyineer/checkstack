import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";
import { createSystemViaEditor } from "./support/catalog";
import { listOf, listRow } from "./support/lists";

/**
 * A list follows the width it gets, not the width of the screen: beside the
 * open menu of a tablet it has far less room than the screen suggests. Only a
 * real browser has that layout.
 */
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const NAME = `Checkout_and_payment_confirmation_for_every_region_without_a_space_${NS}`;

async function expectListFits({ page, at }: { page: Page; at: string }): Promise<number> {
  await expect(listRow({ page, text: NAME })).toBeVisible({ timeout: 30_000 });
  // Polled: the list picks its layout after the resize.
  await expect
    .poll(
      () =>
        listOf(page).evaluate((list) =>
          [list, ...list.querySelectorAll("*")].filter((element) => {
            const { overflowX } = getComputedStyle(element);
            return (
              (element === list || overflowX === "auto" || overflowX === "scroll") &&
              element.scrollWidth > element.clientWidth + 1
            );
          }).length,
        ),
      { message: `list at ${at}` },
    )
    .toBe(0);
  // Below 900px of its own width it is cards.
  const width = await listOf(page).evaluate((list) => list.clientWidth);
  if (width < 900) await expect(listOf(page).locator("table")).toHaveCount(0);
  return width;
}

test("a list never scrolls sideways, on any screen", async ({ page }) => {
  await page.goto("/systems?configure=1");
  await createSystemViaEditor({ page, name: NAME });
  await page.goto("/systems?configure=1");

  for (const width of [320, 390, 768, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expectListFits({ page, at: `${width}px` });
  }

  // A tablet, first with the narrow menu, then with the menu open.
  await page.setViewportSize({ width: 1024, height: 900 });
  const narrowMenu = await expectListFits({ page, at: "1024px" });
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expect
    .poll(() => listOf(page).evaluate((list) => list.clientWidth))
    .toBeLessThan(narrowMenu);
  await expectListFits({ page, at: "1024px with the menu open" });
});
