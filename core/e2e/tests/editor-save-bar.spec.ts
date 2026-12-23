import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * An editor on a phone. The save bar is pinned to the bottom of the screen, so
 * the page has to keep whatever has the focus above it (LATE-30), and a failed
 * save has to say at the field and in the bar what is missing (BC-42). Nothing
 * is saved here, so no other spec is affected.
 */
const EDITOR = "/maintenance/new";

test.describe("an editor on a phone (390x844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("tabbing through the form never puts the focus behind the save bar", async ({ page }) => {
    await page.goto(EDITOR, { timeout: 30_000 });
    const bar = page.locator("[data-shell-bottom-bar]");
    await expect(bar).toBeVisible({ timeout: 30_000 });
    await page.locator("main#main-content input:visible").first().focus();

    const hidden: string[] = [];
    let checked = 0;
    for (let step = 0; step < 60; step++) {
      await page.keyboard.press("Tab");
      const focus = await page.evaluate(() => {
        const active = document.activeElement;
        const saveBar = document.querySelector("[data-shell-bottom-bar]");
        if (!active || !saveBar || active === document.body) return;
        const box = active.getBoundingClientRect();
        return {
          name: active.getAttribute("aria-label") ?? active.id ?? active.textContent ?? active.tagName,
          inBar: saveBar.contains(active),
          // A control taller than the room above the bar only has to start there.
          covered: box.height > 0 && Math.min(box.bottom, box.top + 44) > saveBar.getBoundingClientRect().top + 1,
        };
      });
      if (!focus || focus.inBar) break;
      checked++;
      if (focus.covered) hidden.push(focus.name);
    }
    expect(checked).toBeGreaterThan(5);
    expect(hidden).toEqual([]);
  });

  test("a failed save names the first empty field and goes there", async ({ page }) => {
    await page.goto(EDITOR, { timeout: 30_000 });
    const bar = page.locator("[data-shell-bottom-bar]");
    await expect(bar).toBeVisible({ timeout: 30_000 });
    const main = page.locator("main#main-content");
    await expect(main.locator('[aria-invalid="true"]')).toHaveCount(0);

    await bar.getByRole("button").last().click();
    const first = main.locator('[aria-invalid="true"]').first();
    await expect(first).toBeInViewport();
    const [field, saveBar] = await Promise.all([first.boundingBox(), bar.boundingBox()]);
    expect(field!.y).toBeLessThan(saveBar!.y);
  });
});
