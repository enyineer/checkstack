/**
 * Browser check: a list (`DataTable` with cards) never scrolls sideways,
 * whatever its width. It must drop columns or turn into cards instead, which
 * only a real layout can prove.
 */
import type { Page } from "@playwright/test";

/** One entry per list on the page that is wider than its room. */
export async function listsScrollingSideways({ page }: { page: Page }): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-list="fits"]')].flatMap((list) =>
      [list, ...list.querySelectorAll("*")]
        .filter((element) => {
          const { overflowX } = getComputedStyle(element);
          const scrolls = element === list || overflowX === "auto" || overflowX === "scroll";
          return scrolls && element.scrollWidth > element.clientWidth + 1;
        })
        .map((element) => `${element.scrollWidth}px in ${element.clientWidth}px`),
    ),
  );
}
