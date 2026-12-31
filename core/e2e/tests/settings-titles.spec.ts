import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Settings pages never repeat their own title.
 *
 * The settings shell renders the page title as the single `<h1>`. A section
 * card inside the page (an `<h2>`/`<h3>`) that reads the SAME text just says
 * the title twice, one under the other. This crawls every Settings page that
 * is reachable from the settings navigation and asserts that no heading in
 * `<main>` repeats the page's `<h1>` (case-insensitive), and that no two
 * headings of one page are identical.
 *
 * Read-only: it only navigates.
 */

const NAV_TIMEOUT = 30_000;

test.use({ viewport: { width: 1440, height: 900 } });

test("no Settings page renders its title twice", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/settings", { timeout: NAV_TIMEOUT });
  await expect(page.locator("main h1").first()).toBeVisible({
    timeout: NAV_TIMEOUT,
  });

  const hrefs = await page.evaluate(() => {
    const found = new Set<string>();
    for (const anchor of document.querySelectorAll<HTMLAnchorElement>(
      "a[href^='/settings/']",
    )) {
      const path = anchor.getAttribute("href") ?? "";
      // Top-level pages only; sections are tabs of the same page.
      if (path.split("/").length === 3) found.add(path);
    }
    return [...found].toSorted();
  });
  expect(hrefs.length).toBeGreaterThan(5);

  const offenders: string[] = [];
  for (const href of hrefs) {
    await page.goto(href, { timeout: NAV_TIMEOUT });
    await expect(page.locator("main h1").first()).toBeVisible({
      timeout: NAV_TIMEOUT,
    });
    await page.waitForLoadState("networkidle");
    const headings = await page.evaluate(() =>
      [...document.querySelectorAll("main h1, main h2, main h3")]
        .filter((heading) => heading.getClientRects().length > 0)
        .map((heading) => ({
          level: heading.tagName,
          text: (heading.textContent ?? "").replaceAll(/\s+/g, " ").trim(),
        })),
    );
    const seen = new Set<string>();
    for (const { text } of headings) {
      const key = text.toLowerCase();
      if (key === "") continue;
      if (seen.has(key)) offenders.push(`${href}: "${text}"`);
      seen.add(key);
    }
  }
  expect(offenders).toEqual([]);
});
