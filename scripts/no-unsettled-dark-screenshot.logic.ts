/**
 * The predicate behind the "no dark screenshot before the theme settles" guard
 * (`no-unsettled-dark-screenshot.test.ts`). Split out so the check can run
 * without the test runner.
 *
 * The app applies the `light`/`dark` class to `<html>` in an effect, and the
 * table rows animate their colours (`transition-colors`). Emulating a dark
 * colour scheme and screenshotting straight after therefore captures a
 * half-applied theme: light-mode text on a dark background. That was the P2c
 * "invisible text in the dark import table" finding, a screenshot artifact, not
 * a CSS bug. The fix is to switch through `setDarkAndSettle` / `setLight`
 * (`core/e2e/tests/support/theme.ts`), which wait for the settled class.
 */

/** An `emulateMedia` call that pins the colour scheme to dark. */
const DARK_EMULATE = /emulateMedia\(\s*\{[^}]*\bcolorScheme:\s*["']dark["']/g;
/** A wait or assertion that the dark theme has settled on `<html>`. */
const SETTLE_SIGNAL =
  /classList\.contains\(\s*["']dark["']|setDarkAndSettle|toHaveClass\(\s*\/[^/\n]*dark/;
/** A screenshot capture: a direct `page.screenshot` or a local `shot` helper. */
const SCREENSHOT = /\.screenshot\(|await\s+shot(?:Section)?\(/;
/** Where the current theme window ends: the next theme switch or test boundary. */
const WINDOW_END =
  /\bemulateMedia\(|\btest\(|\btest\.(?:describe|use|beforeAll|afterAll|beforeEach|afterEach)\(/;

/**
 * Whether a spec source emulates a dark scheme and screenshots before the theme
 * settles. Each dark-emulate starts a window that ends at the next theme switch
 * or test; a `screenshot(...)` inside that window with no settle signal before
 * it is the bug.
 */
export function hasUnsettledDarkScreenshot({ source }: { source: string }): boolean {
  for (const match of source.matchAll(DARK_EMULATE)) {
    const after = source.slice((match.index ?? 0) + match[0].length);
    const end = after.search(WINDOW_END);
    const window = end === -1 ? after : after.slice(0, end);
    const shotAt = window.search(SCREENSHOT);
    if (shotAt === -1) continue;
    if (!SETTLE_SIGNAL.test(window.slice(0, shotAt))) return true;
  }
  return false;
}
