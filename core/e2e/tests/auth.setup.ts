import { test as setup, expect } from "@checkstack/test-utils-frontend/playwright";
import { ADMIN_USER, ADMIN_STORAGE_STATE } from "./support/auth";
import { expectNoErrorBoundary, watchShellErrors } from "./support/shell";

/**
 * Authentication setup. Runs once (as the `setup` project) before the
 * authenticated specs and persists a logged-in better-auth session for them to
 * reuse via `storageState`.
 *
 * The harness resets to an empty database each run, so the app boots into the
 * first-run onboarding flow. Completing it creates the admin AND auto-signs in
 * (OnboardingPage calls `signIn.email` then redirects to `/`), so by the time we
 * land back on the dashboard the session cookie is set and can be saved. This
 * also gives us real coverage of the onboarding happy path for free.
 */
setup("authenticate (onboard first admin)", async ({ page }) => {
  // A hard load of the front door of an EMPTY instance (UX re-check N1: it
  // crashed into "Something went wrong" instead of opening onboarding).
  const shellErrors = watchShellErrors({ page });
  await page.goto("/");

  // OnboardingCheck redirects a fresh install to /auth/onboarding.
  await page.waitForURL(/\/auth\/onboarding$/);
  await expect(
    page.getByRole("heading", { name: "Welcome to Checkstack" }),
  ).toBeVisible();
  await expectNoErrorBoundary({ page });

  // The onboarding route itself, hard-loaded.
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Welcome to Checkstack" }),
  ).toBeVisible();
  await expectNoErrorBoundary({ page });

  await page.locator("#name").fill(ADMIN_USER.name);
  await page.locator("#email").fill(ADMIN_USER.email);
  await page.locator("#password").fill(ADMIN_USER.password);
  await page.locator("#confirmPassword").fill(ADMIN_USER.password);

  // Every address the page goes through from here (LATE-9: the sign-in form
  // appeared for seconds between setup and Home).
  const visited: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) visited.push(new URL(frame.url()).pathname);
  });
  await page.getByRole("button", { name: "Complete setup" }).click();

  // On success the page briefly shows a confirmation card, auto-signs in, then
  // redirects to "/". The card is transient, so assert on the durable
  // authenticated signal instead: landed on the dashboard with the user menu
  // (a logged-in-only navbar control showing the admin's name), and NOT bounced
  // back to the login/onboarding gate.
  await page.waitForURL((url) => url.pathname === "/", { timeout: 20_000 });
  await expect(
    page.getByRole("button", { name: ADMIN_USER.name }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page).not.toHaveURL(/\/(login|auth\/onboarding)/);
  expect(visited.filter((path) => path !== "/")).toEqual([]);
  await expectNoErrorBoundary({ page });

  // The first page after setup, hard-loaded.
  await page.reload();
  await expect(
    page.getByRole("button", { name: ADMIN_USER.name }),
  ).toBeVisible({ timeout: 15_000 });
  await expectNoErrorBoundary({ page });
  expect(shellErrors).toEqual([]);

  // A new installation starts with sign-up closed. The other actors of the
  // suite sign up themselves, so the administrator opens it.
  const status = await page.request.post("/api/auth/getRegistrationStatus", { data: { json: {} } });
  expect(await status.json()).toMatchObject({ json: { allowRegistration: false } });
  const opened = await page.request.post("/api/auth/setRegistrationStatus", {
    data: { json: { allowRegistration: true } },
  });
  expect(opened.ok(), await opened.text()).toBe(true);

  await page.context().storageState({ path: ADMIN_STORAGE_STATE });
});
