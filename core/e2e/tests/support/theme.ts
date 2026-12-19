import type { Page } from "@playwright/test";

/**
 * Theme switching for screenshots.
 *
 * The app resolves the theme in an effect (`ThemeProvider` toggles the
 * `light`/`dark` class on `<html>` asynchronously) and the table rows animate
 * their colours (`transition-colors`). Emulating a colour scheme therefore does
 * NOT change the DOM synchronously: a screenshot or a contrast probe taken right
 * after the switch can catch a half-applied theme, light-mode text on a dark
 * background. Every dark screenshot must go through {@link setDarkAndSettle}
 * (a repo-wide guard, `scripts/no-unsettled-dark-screenshot.test.ts`, keeps a
 * new spec from emulating dark and screenshotting directly).
 */

/** Wait until `<html>` carries `theme` and its colour transitions have settled. */
async function waitForThemeClass({
  page,
  theme,
}: {
  page: Page;
  theme: "light" | "dark";
}): Promise<void> {
  await page.waitForFunction(
    (wanted) => document.documentElement.classList.contains(wanted),
    theme,
  );
  // Let `transition-colors` on the rows finish before reading or capturing.
  await page.waitForTimeout(300);
}

/** Switch the page to dark and wait for the theme and its transitions to settle. */
export async function setDarkAndSettle(page: Page): Promise<void> {
  await page.emulateMedia({ colorScheme: "dark" });
  await waitForThemeClass({ page, theme: "dark" });
}

/** Switch the page back to light and wait for the theme to settle. */
export async function setLight(page: Page): Promise<void> {
  await page.emulateMedia({ colorScheme: "light" });
  await waitForThemeClass({ page, theme: "light" });
}
