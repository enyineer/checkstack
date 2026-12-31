import type { Locator, Page } from "@playwright/test";

/**
 * A list (`DataTable`) is a table or cards, depending on its own width, so a
 * spec must not assume either. These find the same row in both.
 */

/** The list on the page. */
export function listOf(page: Page): Locator {
  return page.locator("[data-list]");
}

/** The row, or card, that contains `text`. */
export function listRow({ page, text }: { page: Page; text: string | RegExp }): Locator {
  return page
    .locator("[data-list] tbody > tr, [data-list] ul[aria-label] > li")
    .filter({ hasText: text });
}
