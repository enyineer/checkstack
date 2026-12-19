import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import { expectNoErrorBoundary, watchShellErrors } from "./support/shell";

/**
 * Hard loads (a fresh document, not client-side navigation) of the front door
 * and of deep links. The shell renders before the auth plugin replaces the
 * hook-free AccessApi placeholder; a component that renders across that swap
 * crashes the whole app (UX re-check N1: loading `/` directly showed
 * "Something went wrong" for everyone). Client-side navigation never hits the
 * swap, so only a hard load proves it. The fresh-install onboarding hard load
 * is covered by `auth.setup.ts`.
 */

const NAV_TIMEOUT = 30_000;

const DEEP_LINKS = [
  "/",
  "/systems",
  "/health-checks",
  "/incidents",
  "/settings",
  "/settings/announcements",
  "/settings/notification-routing",
] as const;

test.describe("hard loads as the admin", () => {
  for (const path of DEEP_LINKS) {
    test(`${path} renders its page, not the error boundary`, async ({
      page,
    }) => {
      const errors = watchShellErrors({ page });
      await page.goto(path);
      await expect(
        page.getByRole("heading", { level: 1 }).first(),
      ).toBeVisible({ timeout: NAV_TIMEOUT });
      await expectNoErrorBoundary({ page });
      // A reload is the same hard load again.
      await page.reload();
      await expect(
        page.getByRole("heading", { level: 1 }).first(),
      ).toBeVisible({ timeout: NAV_TIMEOUT });
      await expectNoErrorBoundary({ page });
      expect(errors).toEqual([]);
    });
  }
});

test.describe("hard loads as an anonymous visitor", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("/ lands on sign-in, not the error boundary", async ({ page }) => {
    const errors = watchShellErrors({ page });
    await page.goto("/");
    await expect(
      page.getByRole("heading", { level: 1 }).first(),
    ).toBeVisible({ timeout: NAV_TIMEOUT });
    await expectNoErrorBoundary({ page });
    expect(errors).toEqual([]);
  });
});
