import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * One page render sends each read once (UX re-check M13). A hard load of a
 * page used to send the same request two to eight times: the runtime config
 * three times, `myAccessibleTypes` once per tour action, and every read that
 * was in flight when the app remounted for the auth plugin (a query whose
 * function took the abort signal was cancelled and fetched again).
 *
 * Live updates are not duplicates: a signal (a health check run, a new
 * incident) refreshes the reads it touches. The signal socket is held closed
 * here, so every repeated request is a render duplicate.
 */

const NAV_TIMEOUT = 30_000;
/** How long the page may keep loading lazily (panels, below-the-fold reads). */
const SETTLE_MS = 4_000;

const PAGES = [
  "/",
  "/systems",
  "/systems/groups",
  "/health-checks",
  "/incidents",
  "/maintenances",
  "/slos",
  "/dashboards",
  "/automations",
  "/settings/access",
  "/settings/notification-routing",
] as const;

test.describe("one request per read on a page load", () => {
  for (const path of PAGES) {
    test(`${path} sends no request twice`, async ({ page }) => {
      await page.routeWebSocket(/\/api\/signals\/ws/, () => {});
      const counts = new Map<string, number>();
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (!url.pathname.startsWith("/api/")) return;
        const key = `${request.method()} ${url.pathname}${url.search} ${request.postData() ?? ""}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      });
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({
        timeout: NAV_TIMEOUT,
      });
      await page.waitForTimeout(SETTLE_MS);
      const repeated = [...counts.entries()]
        .filter(([, count]) => count > 1)
        .map(([key, count]) => `x${count} ${key.slice(0, 200)}`);
      expect(repeated).toEqual([]);
    });
  }
});
