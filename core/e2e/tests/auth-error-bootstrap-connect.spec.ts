import path from "node:path";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * The auth error page renders a GitHub "Connect" refusal readably.
 *
 * A Connect started from an account still on its administrator-set password is
 * refused: the session may be whoever knew that password, so it may not attach
 * an identity that would survive the real person's takeover. The refusal used
 * to reach the browser as a raw 403 JSON body (the callback re-throws an
 * `APIError` without mapping it). It now redirects to `/auth/error` with the
 * `bootstrap_connect_refused` code, which `describeAuthError` maps to a
 * readable reason. The backend round trip (the redirect itself) is pinned in
 * `core/auth-backend/src/oauth-callback.it.test.ts`; this spec checks what the
 * person actually sees.
 *
 * Public route (no session needed): runs in the authenticated `chromium`
 * project for the shared backend, but reads nothing account-specific.
 */

// 1440x900, light: the documented screenshot geometry.
test.use({
  viewport: { width: 1440, height: 900 },
  colorScheme: "light",
});

const NAV_TIMEOUT = 30_000;

test.describe("auth error page: refused Connect", () => {
  test("shows the readable reason, not a raw JSON body", async ({ page }) => {
    await page.goto("/auth/error?error=bootstrap_connect_refused", {
      waitUntil: "domcontentloaded",
    });

    await expect(
      page.getByRole("heading", { name: "Sign-in failed", level: 1 }),
    ).toBeVisible({ timeout: NAV_TIMEOUT });

    // The mapped title and the shared, readable message.
    await expect(page.getByText("Connect not allowed yet")).toBeVisible();
    await expect(
      page.getByText("An administrator set this account's password."),
    ).toBeVisible();
    await expect(
      page.getByText("Sign in with this sign-in method from the sign-in page"),
    ).toBeVisible();

    // The refusal is never echoed as the machine code or a JSON body.
    const body = (await page.locator("body").textContent()) ?? "";
    expect(body).not.toContain("bootstrap_connect_refused");
    expect(body).not.toContain('"statusCode"');

    // "Connect from settings" loops straight back to this refusal, so the page
    // must not suggest it.
    await expect(
      page.getByText("then connect this one under Settings"),
    ).toHaveCount(0);

    const shotsDir = process.env.SHOTS_DIR;
    if (shotsDir) {
      await page.screenshot({
        path: path.join(shotsDir, "auth-error-bootstrap-connect-refused.png"),
        fullPage: true,
      });
    }
  });

  test("a link cannot put its own words on the page", async ({ page }) => {
    await page.goto("/auth/error?error=Your_account_is_locked._Call_555_0100.");
    await expect(
      page.getByText("Something went wrong while signing you in. Try again."),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("555")).toHaveCount(0);
  });

  test("the message of a sign-in method shows once", async ({ page }) => {
    // The real redirect of a method that is switched off, through the browser.
    await page.goto("/api/auth-saml/saml/login");
    await expect(page).toHaveURL(/\/auth\/error\?error=sign_in_refused$/, { timeout: 30_000 });
    await expect(page.getByText("SAML authentication is not enabled")).toBeVisible();
    expect(await page.evaluate(() => document.cookie)).not.toContain("sign-in-message");
    await page.reload();
    await expect(
      page.getByText("Something went wrong while signing you in. Try again."),
    ).toBeVisible();
  });
});
