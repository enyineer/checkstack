import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { BrowserContext, Page } from "@playwright/test";

/**
 * MANUAL browser click-through of the Backstage -> Checkstack embed integration.
 *
 * NOT part of the CI suite (the default config's `testDir` is `./tests`). It
 * needs a live, SEEDED Checkstack (MCP OAuth + DCR enabled) AND a running
 * Backstage smoke app with the four Checkstack plugins installed, so it cannot
 * run in CI. See README.md.
 *
 * What it proves, end to end, with nothing mocked:
 *  1. A catalog entity annotated `checkstack.dev/system-id` opens the Checkstack
 *     entity tab, which first shows the "Connect Checkstack" card.
 *  2. "Connect Checkstack" opens the Checkstack OAuth consent pop-up; Allow
 *     completes the authorization-code + PKCE round trip and stores the token
 *     server-side in the Backstage backend.
 *  3. The tab then renders LIVE widget data for the linked system AS the viewer
 *     (open problems, incidents, maintenance, SLO budget), and the card renders.
 *  4. The home widgets, the setup checker and the personal connection all render
 *     live state; the link review lists the annotation claim and rejects it.
 *
 * The Checkstack admin is signed in over the API and its session cookie is
 * planted in the browser context, so the consent step is one click.
 */

test.describe.configure({ mode: "serial", timeout: 240_000 });

// Which Backstage theme to render. Backstage follows `prefers-color-scheme`,
// so driving Playwright's `colorScheme` switches the whole app (and the
// Checkstack surfaces, which read the app's theme tokens).
const THEME = (process.env.CHECKSTACK_EMBED_THEME ?? "light") as
  | "light"
  | "dark";

test.use({ viewport: { width: 1440, height: 900 }, colorScheme: THEME });

// The smoke app is a dev server on a plain-HTTP LAN origin, which is not a
// secure context, so `crypto.randomUUID` is unavailable and Backstage's own
// extensions throw. Shim it (dev-only) so the app renders; it does not touch
// any Checkstack code path.
test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    const c = globalThis.crypto as Crypto & { randomUUID?: () => string };
    if (typeof c.randomUUID !== "function") {
      Object.defineProperty(c, "randomUUID", {
        configurable: true,
        value: () =>
          `xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx`.replaceAll(/[xy]/g, (ch) => {
            // CSPRNG only, never a non-cryptographic generator.
            const r = (c.getRandomValues(new Uint8Array(1))[0] ?? 0) & 0xF;
            const v = ch === "x" ? r : (r & 0x3) | 0x8;
            return v.toString(16);
          }),
      });
    }
    // The dev server's error overlays sit above the app and intercept pointer
    // events; drop them as they appear (only on the Backstage dev server, never
    // on the Checkstack origin).
    if (location.hostname !== "localhost") {
      const dropOverlays = () => {
        for (const el of document.querySelectorAll(
          'iframe[id*="overlay" i], div[id*="overlay" i]',
        )) {
          el.remove();
        }
      };
      setInterval(dropOverlays, 300);
    }
  });
});

const CHECKSTACK = (
  process.env.CHECKSTACK_EMBED_BASE_URL ?? "http://localhost:3131"
).replace(/\/$/, "");
const BACKSTAGE = (
  process.env.CHECKSTACK_BACKSTAGE_FRONTEND_URL ?? "http://10.10.0.168:17118"
).replace(/\/$/, "");
const ADMIN_EMAIL = process.env.CHECKSTACK_EMBED_ADMIN_EMAIL ?? "alex@acme.dev";
const ADMIN_PASSWORD =
  process.env.CHECKSTACK_EMBED_ADMIN_PASSWORD ?? "Checkstack-Demo-2026";
const COMPONENT = process.env.CHECKSTACK_EMBED_COMPONENT ?? "checkout-api";
// Set to "1" when the smoke app runs with `checkstack.allowLinkManagement: true`:
// the connection then carries `catalog.system.manage`, so the link review OFFERS
// Link / Reject / Restore (and the read-only assertions flip).
const LINK_MANAGEMENT = process.env.CHECKSTACK_EMBED_LINK_MANAGEMENT === "1";
// A Checkstack system named like the component (`checkout-api` -> "Checkout API")
// that the component is not linked to yet: Checkstack suggests it.
const SUGGESTED_SYSTEM = process.env.CHECKSTACK_EMBED_SUGGESTED_SYSTEM ?? "Checkout API";

const NAV = 30_000;
const CONSENT = 60_000;

/** Capture a screenshot when SHOTS_DIR is set (CI needs no shots dir). */
async function shot({
  page,
  name,
  fullPage = false,
}: {
  page: Page;
  name: string;
  fullPage?: boolean;
}): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}-${THEME}.png`, fullPage });
}

/**
 * Sign in to Checkstack over the API and plant the session cookie on the
 * browser context so the OAuth consent page is one click. The password is read
 * from the environment and never logged.
 */
async function signInToCheckstack({
  context,
}: {
  context: BrowserContext;
}): Promise<void> {
  const res = await fetch(`${CHECKSTACK}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: CHECKSTACK },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  expect(res.ok, `Checkstack sign-in failed: HTTP ${res.status}`).toBeTruthy();
  const cookies = res.headers.getSetCookie().map((raw) => {
    const [pair] = raw.split(";");
    const eq = pair.indexOf("=");
    return {
      name: pair.slice(0, eq),
      value: pair.slice(eq + 1),
      domain: "localhost",
      path: "/",
    };
  });
  expect(cookies.length, "no Checkstack session cookie").toBeGreaterThan(0);
  await context.addCookies(cookies);
}

/** Dismiss the Backstage sign-in page if it appears (guest auto or Enter). */
async function ensureBackstageSignedIn({ page }: { page: Page }): Promise<void> {
  const enter = page.getByRole("button", { name: "Enter", exact: true });
  await page.waitForLoadState("domcontentloaded");
  const deadline = Date.now() + NAV;
  while (Date.now() < deadline) {
    if (await enter.isVisible().catch(() => false)) {
      await enter.click();
      await page.waitForTimeout(1000);
      return;
    }
    if (
      await page
        .getByRole("link", { name: "Catalog" })
        .first()
        .isVisible()
        .catch(() => false)
    ) {
      return;
    }
    await page.waitForTimeout(300);
  }
}

/** Open a Backstage page, signing in as a guest first when needed. */
async function gotoBackstage({
  page,
  path,
}: {
  page: Page;
  path: string;
}): Promise<void> {
  await page.goto(`${BACKSTAGE}${path}`, { waitUntil: "load" });
  await ensureBackstageSignedIn({ page });
  await page.goto(`${BACKSTAGE}${path}`, { waitUntil: "load" });
}

/** Complete the Checkstack OAuth consent pop-up the Connect button opens. */
async function approveConnectConsent({
  page,
  open,
  onConsent,
}: {
  page: Page;
  open: () => Promise<unknown>;
  onConsent: (popup: Page) => Promise<void>;
}): Promise<void> {
  // Register the pop-up listener BEFORE the click that opens it: the pop-up is
  // created by `window.open` in the click handler, so awaiting the click first
  // can miss the `popup` event entirely.
  const [popup] = await Promise.all([
    page.waitForEvent("popup", { timeout: NAV }),
    open(),
  ]);
  await popup.waitForLoadState("domcontentloaded");
  // The FIRST authorization shows the consent screen; a repeat authorization
  // for an already-approved client is approved silently and lands straight on
  // the callback. Handle both.
  const allow = popup.getByRole("button", { name: "Allow", exact: true });
  const showedConsent = await allow
    .waitFor({ state: "visible", timeout: 15_000 })
    .then(() => true)
    .catch(() => false);
  if (showedConsent) {
    await onConsent(popup);
    await allow.click();
  }
  await popup.waitForEvent("close", { timeout: CONSENT }).catch(() => {});
}

test("the annotated entity renders live Checkstack data after Connect", async ({
  page,
  context,
}) => {
  await signInToCheckstack({ context });

  // Start from a clean slate. The smoke backend persists its token store, so a
  // previous run may have left the viewer connected; disconnect first so the
  // full OAuth round trip below is always exercised.
  await gotoBackstage({ page, path: "/checkstack" });
  const disconnect = page.getByTestId("cs-disconnect");
  await disconnect.waitFor({ state: "visible", timeout: 10_000 }).catch(() => {});
  if (await disconnect.isVisible().catch(() => false)) {
    await disconnect.click();
    await expect(disconnect).toBeHidden({ timeout: NAV });
  }

  await gotoBackstage({
    page,
    path: `/catalog/default/component/${COMPONENT}`,
  });

  // The Checkstack tab is contributed by the plugin (NFS entity content nav
  // renders links, not ARIA tabs).
  const tab = page
    .getByRole("navigation", { name: "Content navigation" })
    .getByRole("link", { name: "Checkstack", exact: true });
  await expect(tab).toBeVisible({ timeout: NAV });
  await tab.click();

  // Not connected yet: the Connect card is shown.
  const connect = page.getByRole("button", { name: /Connect Checkstack/i });
  await expect(connect.first()).toBeVisible({ timeout: NAV });
  await shot({ page, name: "live-entity-tab-needs-connect" });

  // Connect: a real OAuth round trip through the Checkstack consent page.
  await approveConnectConsent({
    page,
    open: () => connect.first().click(),
    onConsent: (popup) =>
      shot({ page: popup, name: "live-connect-consent" }),
  });

  // The tab reloads and renders the live widgets for the linked system.
  const openProblems = page.getByText("Open problems", { exact: false });
  await expect(openProblems.first()).toBeVisible({ timeout: NAV });
  await expect(
    page.getByRole("link", { name: /Open in Checkstack/i }).first(),
  ).toBeVisible({ timeout: NAV });

  // The link header states the REAL link (not "not linked"), with its readable
  // source. The link is stored by the annotation-link reporter reading the
  // smoke app's catalog, so the source is the catalog file the entity came from.
  const linkBar = page.getByTestId("cs-link-bar");
  await expect(linkBar).toContainText("Linked to", { timeout: NAV });
  await expect(linkBar).not.toContainText("not linked");
  await expect(linkBar).toContainText(".yaml");

  // Every default widget a domain contributes renders on the tab: health, the
  // health checks list, open problems, incidents, maintenance and the SLO budget.
  const tabBody = page.getByTestId("cs-entity-tab");
  for (const title of [
    "Health",
    "Open problems",
    "Incidents",
    "Maintenance",
    "SLO budget",
    "Health checks",
  ]) {
    await expect(tabBody.getByText(title, { exact: true }).first()).toBeVisible({
      timeout: NAV,
    });
  }
  await shot({ page, name: "live-entity-tab" });

  // The status card on the overview tab renders the Checkstack status widget.
  await page
    .getByRole("navigation", { name: "Content navigation" })
    .getByRole("link", { name: "Overview", exact: true })
    .click();
  const card = page.getByTestId("cs-entity-card");
  await expect(card).toBeVisible({ timeout: NAV });
  // Wait for the card's widget to resolve (not the loading skeleton). The
  // status IS the toned badge (the item's `badge`), never a stray neutral
  // "Health" badge above a separate status line.
  const statusBadge = card.getByTestId("cs-badge");
  await expect(statusBadge).toBeVisible({ timeout: NAV });
  // "No data" on an unseeded system, "Up" once a health check has run.
  await expect(statusBadge).toContainText(/No data|Up|Degraded|Down/);
  await shot({ page, name: "live-entity-card" });
});

test("home widgets, setup checker, personal connection and link review render live", async ({
  page,
  context,
}) => {
  await signInToCheckstack({ context });

  // The setup checker reports the live wiring (reachable, schema, DCR, tokens).
  await gotoBackstage({ page, path: "/checkstack/setup" });
  await expect(page.getByText(/Checkstack reachable/i)).toBeVisible({
    timeout: NAV,
  });
  await expect(
    page.getByText(/Widget layout contract matches/i),
  ).toBeVisible({ timeout: NAV });
  await shot({ page, name: "live-setup-checker" });

  // The Backstage home page: every Checkstack home widget renders live (the
  // viewer stayed connected from the entity-tab test), light and dark.
  await gotoBackstage({ page, path: "/home" });
  for (const id of ["problems", "systems", "maintenance", "slo", "runs", "dashboards"]) {
    await expect(page.getByTestId(`cs-home-${id}`)).toBeVisible({
      timeout: NAV,
    });
  }
  await shot({ page, name: "live-home-widgets", fullPage: true });

  // The personal connection page: Connect again is offered (fresh context).
  await gotoBackstage({ page, path: "/checkstack" });
  await expect(page.getByText(/Checkstack/i).first()).toBeVisible({
    timeout: NAV,
  });
  // The connection names the person, not their raw Checkstack user id.
  await expect(page.getByTestId("cs-connection-summary")).toContainText(
    "Alex Rivera",
    { timeout: NAV },
  );
  await shot({ page, name: "live-personal-connection" });

  // The link review lists the annotation claim. The connection is READ-ONLY
  // (the plugin requests the `checkstack:write:none` level), so the manage
  // actions are HIDDEN rather than shown disabled: a denied action is never
  // offered.
  await gotoBackstage({ page, path: "/checkstack/links" });
  const review = page.getByTestId("cs-link-review");
  await expect(review).toBeVisible({ timeout: NAV });

  // The annotation claim lives on its own tab (the default tab is suggestions).
  await review.getByRole("tab", { name: /Claimed by annotation/ }).click();
  // `first()`: a suggestion accepted by an earlier run is a second claim.
  const claimRow = review
    .getByRole("row", { name: new RegExp(`component:default/${COMPONENT}`) })
    .first();
  await expect(claimRow).toBeVisible({ timeout: NAV });
  const manageActions = claimRow.getByRole("button", { name: /Reject|Restore|Link/ });
  await (LINK_MANAGEMENT ? expect(manageActions.first()).toBeVisible() : expect(manageActions).toBeHidden());
  await shot({ page, name: "live-link-review" });
});

test("link review: Link, Reject and Restore with link management on", async ({
  page,
  context,
}) => {
  test.skip(!LINK_MANAGEMENT, "needs checkstack.allowLinkManagement (CHECKSTACK_EMBED_LINK_MANAGEMENT=1)");
  await signInToCheckstack({ context });
  await gotoBackstage({ page, path: "/checkstack/links" });
  const review = page.getByTestId("cs-link-review");
  await expect(review).toBeVisible({ timeout: NAV });
  const row = ({ system }: { system: RegExp }) =>
    review.getByRole("row", {
      name: new RegExp(String.raw`component:default/${COMPONENT}\s+${system.source}`),
    });

  // Link: accept the name suggestion. A suggestion exists only until it is
  // accepted, so a re-run against the same Checkstack skips this step.
  await review.getByRole("tab", { name: /Suggested/ }).click();
  const suggested = row({ system: new RegExp(String.raw`${SUGGESTED_SYSTEM}\b`) });
  if (await suggested.isVisible({ timeout: 5000 }).catch(() => false)) {
    await shot({ page, name: "live-link-review-suggested" });
    await suggested.getByRole("button", { name: "Link" }).click();
    await expect(suggested).toBeHidden({ timeout: NAV });
  }

  // Reject: the annotation claim moves to the Ignored tab.
  await review.getByRole("tab", { name: /Claimed by annotation/ }).click();
  // The original annotation claim, not the suggestion accepted above.
  const claim = row({ system: new RegExp(String.raw`(?!${SUGGESTED_SYSTEM}\b)\S+.*\.yaml`) });
  await expect(claim).toBeVisible({ timeout: NAV });
  await claim.getByRole("button", { name: "Reject" }).click();
  await expect(claim).toBeHidden({ timeout: NAV });

  await review.getByRole("tab", { name: /Ignored/ }).click();
  // The same claim, now on the rejected list.
  const ignored = claim;
  await expect(ignored).toBeVisible({ timeout: NAV });
  await shot({ page, name: "live-link-review-ignored" });

  // Restore: it returns to the claimed tab.
  await ignored.getByRole("button", { name: "Restore" }).click();
  await expect(ignored).toBeHidden({ timeout: NAV });
  await review.getByRole("tab", { name: /Claimed by annotation/ }).click();
  await expect(claim).toBeVisible({ timeout: NAV });
  await shot({ page, name: "live-link-review-restored" });
});
