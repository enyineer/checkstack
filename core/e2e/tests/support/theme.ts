import type { Page } from "@playwright/test";

/**
 * Theme switching for screenshots.
 *
 * The app resolves the theme in an effect (`ThemeProvider` toggles the
 * `light`/`dark` class on `<html>` asynchronously) and the table rows animate
 * their colors (`transition-colors`). Emulating a color scheme therefore does
 * NOT change the DOM synchronously: a screenshot or a contrast probe taken right
 * after the switch can catch a half-applied theme, light-mode text on a dark
 * background. Every dark screenshot must go through {@link setDarkAndSettle}
 * (a repo-wide guard, `scripts/no-unsettled-dark-screenshot.test.ts`, keeps a
 * new spec from emulating dark and screenshotting directly).
 */

/** Longest wait for the transitions of a page. */
const SETTLE_TIMEOUT_MS = 10_000;

/**
 * Wait until nothing on the page is still fading: every transition and every
 * animation that ends has ended. A fixed pause was too short for rows inside a
 * sheet, which stayed dim in the picture. An endless animation (a spinner, a
 * skeleton) does not count. `getAnimations` also starts the transitions the
 * last class change caused, so none is missed.
 */
export async function waitForTransitions(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      document
        .getAnimations()
        .every(
          (animation) =>
            animation.playState !== "running" ||
            animation.effect?.getComputedTiming().endTime === Infinity,
        ),
    undefined,
    { timeout: SETTLE_TIMEOUT_MS },
  );
}

/** Wait until `<html>` carries `theme` and its color transitions have settled. */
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
  await waitForTransitions(page);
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
