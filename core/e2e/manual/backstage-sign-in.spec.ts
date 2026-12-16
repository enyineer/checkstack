import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext, Page } from "@playwright/test";

/**
 * MANUAL browser click-through of the personal "Sign in with Backstage" flow
 * against a REAL Backstage 1.57 app (New Frontend System). See README.md.
 *
 * NOT part of the CI suite: the default config's `testDir` is `./tests`, so
 * this file is only ever run explicitly with `--config manual/playwright.config.ts`.
 * It needs a running Backstage smoke app (ports 17117/17118) that Checkstack
 * reaches over the network, so it cannot run in CI.
 *
 * What it proves, end to end:
 *  1. The admin "Test sign-in" button does a real OAuth round trip (guest
 *     sign-in + Backstage consent) and reports it passed.
 *  2. A person then connects with "Sign in with Backstage": Backstage guest
 *     sign-in, the OAuth consent page, approve, and back in Checkstack the
 *     card shows Connected.
 *
 * Nothing here is a mock: the browser really leaves Checkstack, signs in to
 * Backstage, approves the OAuth client and comes back. The Backstage static
 * token / client secret are read from the environment and never logged.
 */

test.describe.configure({ mode: "serial", timeout: 180_000 });

// Light theme at the screenshot size, whatever the OS leaves.
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const PORT = process.env.CHECKSTACK_E2E_PORT ?? "3128";

const BACKSTAGE_STRATEGY = "notification-backstage.backstage";
const BACKSTAGE_BASE_URL = (
  process.env.CHECKSTACK_BACKSTAGE_BASE_URL ?? "http://10.10.0.168:17117"
).replace(/\/$/, "");
const BACKSTAGE_CLIENT_ID =
  process.env.CHECKSTACK_BACKSTAGE_CLIENT_ID ?? "checkstack";
const BACKSTAGE_TOKEN = process.env.CHECKSTACK_TOKEN ?? "";
const BACKSTAGE_CLIENT_SECRET = process.env.CHECKSTACK_CLIENT_SECRET ?? "";

const NAV = 30_000;
const CONSENT = 60_000;

/** Call an oRPC procedure and unwrap its `{ json }` envelope. */
async function orpc<T = Record<string, unknown>>({
  request,
  plugin,
  proc,
  input,
}: {
  request: APIRequestContext;
  plugin: string;
  proc: string;
  input?: unknown;
}): Promise<T> {
  const res = await request.post(`/api/${plugin}/${proc}`, {
    data: { json: input ?? {} },
  });
  const text = await res.text();
  expect(
    res.ok(),
    `${plugin}.${proc} failed: HTTP ${res.status()} ${text}`,
  ).toBeTruthy();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return (body.json ?? body) as T;
}

/** Capture a screenshot when SHOTS_DIR is set (CI needs no shots dir). */
async function shot({ page, name }: { page: Page; name: string }): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png` });
}

/** Pin the theme to Light through the UI so screenshots are deterministic. */
async function setLightTheme({ page }: { page: Page }): Promise<void> {
  await page.goto("/settings/appearance", { waitUntil: "load" });
  const group = page.getByRole("radiogroup", { name: "Theme" });
  await expect(group).toBeVisible({ timeout: NAV });
  const light = group.getByRole("radio", { name: "Light" });
  await light.click();
  await expect(light).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("html")).toHaveClass(/(^|\s)light(\s|$)/);
}

/**
 * Remove the Backstage DEV SERVER's error overlays if present. The smoke app
 * runs as a dev server on a plain-HTTP, non-localhost origin, where
 * `crypto.randomUUID` is unavailable (it needs a secure context), so the app
 * shows a runtime error and the dev server's overlay iframes
 * (`react-refresh-overlay` / `webpack-dev-server-client-overlay`) cover the page
 * and intercept pointer events. They are unrelated to Checkstack and only exist
 * in this manual setup; dropping the iframes lets the consent buttons be
 * clicked.
 */
async function clearBackstageDevOverlay({ page }: { page: Page }): Promise<void> {
  await page.evaluate(() => {
    const overlays = document.querySelectorAll(
      'iframe[id*="overlay" i], div[id*="overlay" i], [data-overlay-container] > iframe',
    );
    for (const overlay of overlays) {
      overlay.remove();
    }
  });
}

/**
 * Drive the Backstage side of one OAuth round trip: wait for the sign-in /
 * consent page the authorize endpoint sends the browser to, sign in as a guest
 * if the guest card is shown, then wait for the consent page, take its
 * screenshot and press Authorize.
 */
async function approveBackstageConsent({
  page,
  onConsent,
}: {
  page: Page;
  onConsent: () => Promise<void>;
}): Promise<void> {
  const authorize = page.getByRole("button", { name: "Authorize", exact: true });
  const guestEnter = page.getByRole("button", { name: "Enter", exact: true });

  // The Backstage backend's authorize endpoint redirects to the frontend
  // sign-in page; the guest provider may sign in automatically or show a
  // "Guest" card with an Enter button.
  await expect(authorize.or(guestEnter).first()).toBeVisible({ timeout: CONSENT });
  if (await guestEnter.isVisible().catch(() => false)) {
    await expect(async () => {
      await clearBackstageDevOverlay({ page });
      await guestEnter.click({ timeout: 5000 });
    }).toPass({ timeout: CONSENT });
  }

  await expect(authorize).toBeVisible({ timeout: CONSENT });
  // Drop the dev overlay again in case it came back, then screenshot and click.
  await clearBackstageDevOverlay({ page });
  await onConsent();
  await expect(async () => {
    await clearBackstageDevOverlay({ page });
    await authorize.click({ timeout: 5000 });
  }).toPass({ timeout: CONSENT });
}

test("seed: configure the Backstage channel and run the admin Test sign-in", async ({
  page,
}) => {
  expect(
    BACKSTAGE_TOKEN.length > 0 && BACKSTAGE_CLIENT_SECRET.length > 0,
    "Set CHECKSTACK_TOKEN and CHECKSTACK_CLIENT_SECRET (see manual/README.md).",
  ).toBe(true);

  await setLightTheme({ page });

  // Turn the channel on with its Backstage URL, static token and the static
  // OAuth client (the same call the channel setup page makes).
  await orpc({
    request: page.request,
    plugin: "notification",
    proc: "updateDeliveryStrategy",
    input: {
      strategyId: BACKSTAGE_STRATEGY,
      enabled: true,
      config: {
        baseUrl: BACKSTAGE_BASE_URL,
        token: BACKSTAGE_TOKEN,
        oauthClientId: BACKSTAGE_CLIENT_ID,
        oauthClientSecret: BACKSTAGE_CLIENT_SECRET,
        useClientIdMetadataDocument: false,
      },
    },
  });

  // The channel's setup page (Settings > Notification routing > Backstage).
  await page.goto(`/settings/notification-routing/channel/${BACKSTAGE_STRATEGY}`, {
    waitUntil: "load",
  });
  await expect(
    page.getByRole("heading", { name: "Backstage", level: 1 }),
  ).toBeVisible({ timeout: NAV });

  const heading = page.getByRole("heading", {
    name: "How people connect to Backstage",
  });
  await expect(heading).toBeVisible({ timeout: NAV });

  // The admin Test sign-in: a real OAuth round trip with the admin's own
  // Backstage user (guest here).
  await page.getByRole("button", { name: "Test sign-in" }).click();
  await approveBackstageConsent({ page, onConsent: async () => {} });

  // Back in Checkstack on the admin section, with the result in the URL.
  await page.waitForURL(
    new RegExp(`localhost:${PORT}/settings/notification-routing/channel/`),
    { timeout: NAV },
  );
  await expect(page.getByText(/Test sign-in passed/)).toBeVisible({
    timeout: NAV,
  });
  await expect(
    page.getByText("Sign in with Backstage is available."),
  ).toBeVisible({ timeout: NAV });

  await heading.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await shot({ page, name: "bs-consent-04-test-sign-in-result" });
});

test("personal: Sign in with Backstage, consent, and back connected", async ({
  page,
}) => {
  await page.goto("/settings/notifications", { waitUntil: "load" });
  await expect(
    page.getByRole("heading", { name: "Your channels" }),
  ).toBeVisible({ timeout: NAV });

  const signIn = page.getByRole("button", { name: "Sign in with Backstage" });
  await expect(signIn).toBeVisible({ timeout: NAV });
  // Not connected yet.
  await expect(page.getByText("Not connected")).toBeVisible();

  await signIn.scrollIntoViewIfNeeded();
  await shot({ page, name: "bs-consent-01-personal-card-before" });

  await signIn.click();
  await approveBackstageConsent({
    page,
    onConsent: () => shot({ page, name: "bs-consent-02-backstage-consent" }),
  });

  await page.waitForURL(
    new RegExp(`localhost:${PORT}/settings/notifications`),
    { timeout: NAV },
  );

  // The card now shows the proven Backstage user. The toast also says
  // "Connected as ...", so scope to the durable card line.
  const connectedLine = page.getByText(/signed in with Backstage/);
  await expect(connectedLine).toBeVisible({ timeout: NAV });
  await expect(page.getByText("Not connected")).toHaveCount(0);

  await connectedLine.scrollIntoViewIfNeeded();
  await shot({ page, name: "bs-consent-03-personal-card-connected" });
});
