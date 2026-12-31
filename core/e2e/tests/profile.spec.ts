import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import { ADMIN_USER } from "./support/auth";

/**
 * Auth: profile, password, and strategy management.
 *
 * The browser is already authenticated as the onboarded admin (see
 * `auth.setup.ts`), so navigating to the auth routes renders the in-app pages
 * rather than the login gate. The admin's identity is fixed by the onboarding
 * setup: name "E2E Admin", email "e2e-admin@checkstack.local".
 *
 * Runs serially against one shared, fresh DB. The logout test signs in its own
 * session (a fresh context) so it never ends the admin session the rest of the
 * suite shares.
 */
test.describe.configure({ mode: "serial" });

// Mirrors ADMIN_USER from tests/support/auth.ts (not imported - that file is a
// shared, off-limits helper). Kept in sync by the onboarding setup project.
const ADMIN_NAME = "E2E Admin";
const ADMIN_EMAIL = "e2e-admin@checkstack.local";

test.describe("auth profile, password & strategies", () => {
  test("a guest hitting /settings/profile is redirected to login (no 401 spam)", async ({
    browser,
  }) => {
    // Regression guard: the profile route carries no access rule, so an
    // anonymous visitor could previously reach the page and fire the
    // authenticated-only `getCurrentUserProfile` query into a guaranteed 401.
    // The page now resolves the session first and bounces guests to login.
    // newContext() inherits the project's `use.storageState` (the admin
    // session), so the guest context must explicitly clear it.
    const guestContext = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const guestPage = await guestContext.newPage();
    try {
      await guestPage.goto("/settings/profile");
      await guestPage.waitForURL(/\/auth\/login/, { timeout: 30_000 });
      await expect(
        guestPage.getByText("Sign in to your account"),
      ).toBeVisible({ timeout: 30_000 });

      // Nothing filled in: our own words under the fields, not the browser's.
      await guestPage.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(guestPage.getByText("Enter an email.")).toBeVisible();
      await expect(guestPage.getByText("Enter a password.")).toBeVisible();

      // Refused by the real server: one sentence that says neither which of the
      // two is wrong nor whether the account exists.
      await guestPage.locator("#email").fill("nobody@example.com");
      await guestPage.locator("#password").fill("not-the-password");
      await guestPage.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(
        guestPage.getByRole("alert").filter({ hasText: "Email or password is not right." }),
      ).toBeVisible();
    } finally {
      await guestContext.close();
    }
  });

  test("profile page renders the admin's name and email", async ({ page }) => {
    await page.goto("/settings/profile");

    await expect(
      page.getByRole("heading", { name: "Profile", level: 1 }),
    ).toBeVisible({ timeout: 20_000 });
    // The settings shell renders the page description from its descriptor.
    await expect(
      page.getByText(
        "Your name and email, your password, the sign-in methods connected to your account",
      ),
    ).toBeVisible();

    // The form is seeded from the current user's profile query.
    await expect(page.getByLabel("Display name")).toHaveValue(ADMIN_NAME);
    await expect(page.getByLabel("Email")).toHaveValue(ADMIN_EMAIL);

    // The credential admin can reach the change-password flow from here.
    await expect(
      page.getByRole("link", { name: "Change password" }),
    ).toBeVisible();
  });

  test("change-password form renders its fields", async ({ page }) => {
    await page.goto("/settings/profile/password");

    await expect(
      page.getByRole("heading", { name: "Change password" }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByText("The password you sign in to Checkstack with."),
    ).toBeVisible();

    await expect(page.getByLabel("Current password")).toBeVisible();
    await expect(
      page.getByLabel("New password", { exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("Confirm new password")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Change password" }),
    ).toBeVisible();
  });

  test("change-password surfaces a weak-password validation error", async ({
    page,
  }) => {
    await page.goto("/settings/profile/password");
    await expect(
      page.getByRole("heading", { name: "Change password" }),
    ).toBeVisible({ timeout: 20_000 });

    // The rules are a live list: "weak" ticks one of the four. Submitting it
    // is refused in the page, so the admin's password stays as it is for the
    // logout test below.
    await page.getByLabel("Current password").fill("not-the-password");
    await page.getByLabel("New password", { exact: true }).fill("weak");
    await page.getByLabel("Confirm new password").fill("weak");
    await expect(page.locator('[data-rule="met"]')).toHaveText(/One lowercase letter/);

    await page.getByRole("button", { name: "Change password" }).click();
    await expect(
      page.getByText("This password does not meet every rule."),
    ).toBeVisible();
    await expect(page.locator('[data-rule="missing"]')).toHaveCount(3);
    await expect(page.getByLabel("New password", { exact: true })).toBeFocused();
  });

  test("change-password surfaces a password-mismatch error", async ({
    page,
  }) => {
    await page.goto("/settings/profile/password");
    await expect(
      page.getByRole("heading", { name: "Change password" }),
    ).toBeVisible({ timeout: 20_000 });

    // A strong-but-mismatched confirmation is said under the second field.
    // Again, nothing is submitted.
    await page
      .getByLabel("New password", { exact: true })
      .fill("StrongPass123");
    await page.getByLabel("Confirm new password").fill("StrongPass124");

    await expect(page.getByText("The passwords do not match.")).toBeVisible();
  });

  test("sign-in settings list the enabled credential method and open its setup page", async ({
    page,
  }) => {
    // Methods are the first section of Settings > Sign-in: compact rows, no
    // inline forms.
    await page.goto("/settings/sign-in");

    await expect(
      page.getByRole("heading", { name: "Sign-in", level: 1 }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByRole("tab", { name: "Sign-in methods" }),
    ).toHaveAttribute("aria-selected", "true");

    // The built-in credential method ("Email and password") is listed as a row
    // with its badge and a link to its own setup page.
    const row = page.getByTestId("sign-in-method-credential");
    await expect(row).toBeVisible();
    await expect(row.getByText("Email and password", { exact: true })).toBeVisible();
    await expect(row.getByText("On", { exact: true })).toBeVisible();
    await expect(row.getByRole("switch")).toHaveCount(0);

    await row.getByRole("link", { name: "Edit Email and password" }).click();

    // The setup page: the method's name as the title, the Status switch, no
    // Test section (the credential method has nothing to test).
    await expect(page).toHaveURL(/\/settings\/sign-in\/strategy\/credential$/);
    await expect(
      page.getByRole("heading", { name: "Email and password", level: 1 }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByRole("switch", { name: /Let people sign in with Email and password/ }),
    ).toBeChecked();
    await expect(page.getByRole("button", { name: "Run test" })).toHaveCount(0);

    // Cancel with no changes goes straight back to the list.
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page).toHaveURL(/\/settings\/sign-in\/strategies$/);
    await expect(page.getByTestId("sign-in-method-credential")).toBeVisible();
  });

  // Signing out deletes the session ROW. The suite shares ONE admin session (the
  // storage state every spec loads), so signing out of that session logged the
  // admin out for every spec still running: the failure showed up minutes later
  // (once the signed session cookie cache expired) as a sign-in page in an
  // unrelated, late-starting spec. This test therefore signs in its OWN session
  // in a fresh context and signs out of that one.
  test("logging out via the user menu drops the session", async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      baseURL,
    });
    try {
      const signIn = await context.request.post("/api/auth/sign-in/email", {
        data: { email: ADMIN_USER.email, password: ADMIN_USER.password },
        headers: { origin: baseURL ?? "" },
      });
      expect(signIn.ok(), `sign-in of the logout session: HTTP ${signIn.status()}`).toBeTruthy();
      const page = await context.newPage();
      await page.goto("/");

      // The user-menu trigger in the navbar is labeled with the admin's name.
      const userMenu = page.getByRole("button", { name: ADMIN_NAME });
      await expect(userMenu).toBeVisible({ timeout: 20_000 });
      await userMenu.click();

      // The auth plugin contributes a "Sign out" item to the user menu.
      const logout = page.getByRole("menuitem", { name: "Sign out" });
      await expect(logout).toBeVisible();
      await logout.click();

      // signOut clears the session in place: the navbar swaps the authenticated
      // user menu for an anonymous "Sign in" link pointing at the login gate, and
      // the admin's user-menu trigger disappears. We assert these durable signals
      // rather than a hard redirect (the dashboard stays mounted).
      // The top bar's link (Home's guest card offers a second "Sign in").
      const loginLink = page
        .getByRole("banner")
        .getByRole("link", { name: "Sign in" });
      await expect(loginLink).toBeVisible({ timeout: 20_000 });
      await expect(loginLink).toHaveAttribute("href", "/auth/login");
      await expect(
        page.getByRole("button", { name: ADMIN_NAME }),
      ).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});
