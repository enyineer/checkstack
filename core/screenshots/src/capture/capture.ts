import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { extractErrorMessage } from "@checkstack/common";
import {
  ADMIN,
  BASE_URL,
  DEVICE_SCALE_FACTOR,
  LOW_POWER_STORAGE_KEY,
  OUT_DIR,
  PUBLIC_ORIGIN,
  THEME_STORAGE_KEY,
  VIEWPORT,
} from "../config.ts";
import { buildShots, type Shot } from "./manifest.ts";
import type { SeedRefs } from "../seed/types.ts";

/**
 * Drive a headless Chromium over the seeded instance and write one PNG per
 * manifest entry into the staging output dir.
 *
 * We drive `chromium` directly rather than the Playwright test-runner: there is
 * one long-lived booted instance and a flat list of bespoke shots (each with
 * its own route, pre-actions, and clip), which a single scripted context
 * expresses far more directly than the runner's project/worker machinery.
 *
 * Every shot renders in forced dark theme at a retina desktop viewport for a
 * consistent, premium marketing look.
 */
export async function captureAll({
  refs,
}: {
  refs: SeedRefs;
}): Promise<{ captured: string[]; failed: string[] }> {
  // Start from a clean output dir so shots dropped/renamed between runs never
  // linger as stale files that could be copied into a repo by mistake.
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });
  // SHOTS_ONLY=a,b limits the run to the named shots (fast recaptures).
  const only = process.env.SHOTS_ONLY?.split(",").map((name) => name.trim());
  const shots = buildShots(refs).filter(
    (shot) => only === undefined || only.includes(shot.name),
  );
  const browser = await chromium.launch();
  try {
    const page = await openAuthenticatedPage(browser);
    const captured: string[] = [];
    const failed: string[] = [];
    for (const shot of shots) {
      try {
        await captureShot({ page, shot });
        captured.push(shot.name);
         
        console.log(`  captured ${shot.name}`);
      } catch (error) {
        failed.push(shot.name);
         
        console.warn(`  FAILED ${shot.name}: ${extractErrorMessage(error)}`);
      }
    }
    return { captured, failed };
  } finally {
    await browser.close();
  }
}

/**
 * Open a dark-themed, retina-viewport context, force the UI theme to dark
 * before any app code runs, and log the seeded admin in through the real login
 * form so every subsequent shot is authenticated as a named user.
 */
export interface PageOptions {
  viewport?: { width: number; height: number };
  theme?: "dark" | "light";
  /** A phone: touch, mobile user agent and a mobile-sized layout. */
  mobile?: boolean;
  /** Pixel ratio (default {@link DEVICE_SCALE_FACTOR}). */
  deviceScaleFactor?: number;
  /** Sign in as someone else than the seeded admin. */
  credentials?: { email: string; password: string };
}

export async function openAuthenticatedPage(
  browser: Browser,
  {
    viewport = VIEWPORT,
    theme = "dark",
    mobile = false,
    deviceScaleFactor = DEVICE_SCALE_FACTOR,
    credentials = ADMIN,
  }: PageOptions = {},
): Promise<Page> {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor,
    isMobile: mobile,
    hasTouch: mobile,
    colorScheme: theme,
    // Porcelain is flat: reduced motion skips entry transitions so every frame
    // shows the settled UI, deterministically.
    reducedMotion: "reduce",
    baseURL: PUBLIC_ORIGIN,
  });
  await serveOriginLocally({ context });
  // Seed UI preferences before any app code runs:
  //  - dark theme (the ThemeProvider reads this key), and
  //  - the low-power cache off, so the app renders its normal (full-power)
  //    variant; motion is suppressed by `reducedMotion` above.
  await context.addInitScript(
    ([themeKey, themeValue, lowPowerKey]) => {
      globalThis.localStorage.setItem(themeKey, themeValue);
      globalThis.localStorage.setItem(lowPowerKey, "false");
    },
    [THEME_STORAGE_KEY, theme, LOW_POWER_STORAGE_KEY] as const,
  );

  const page = await context.newPage();
  await page.goto("/auth/login");
  await page.locator("#email").fill(credentials.email);
  await page.locator("#password").fill(credentials.password);
  await page.locator("button[type=submit]").first().click();
  // Onboarding/login lands on the app shell; wait until we've left auth routes.
  await page.waitForURL((url) => !url.pathname.startsWith("/auth/"), {
    timeout: 30_000,
  });
  return page;
}

/**
 * The browser addresses the instance by {@link PUBLIC_ORIGIN} (a reserved name
 * that never resolves); every request for it is answered by the local backend, and every other host is refused, so nothing leaves the
 * machine and no shot shows a localhost URL.
 */
async function serveOriginLocally({
  context,
}: {
  context: BrowserContext;
}): Promise<void> {
  const publicHost = new URL(PUBLIC_ORIGIN).host;
  await context.route(
    (url) => url.host !== publicHost,
    (route) => route.abort(),
  );
  await context.route(
    (url) => url.host === publicHost,
    async (route) => {
      const url = route.request().url().replace(PUBLIC_ORIGIN, BASE_URL);
      try {
        const response = await route.fetch({ url, maxRedirects: 0, timeout: 90_000 });
        await route.fulfill({ response });
      } catch {
        // a request that outlives the timeout fails the page request, not the run
        await route.abort().catch(() => {});
      }
    },
  );
  // Playwright cannot point a routed WebSocket at another URL, so the live
  // signal socket is answered by a silent mock: it opens and stays quiet.
  // Every screen still loads its data over the routed RPC calls; a shot is a
  // still frame and needs no live updates.
  await context.routeWebSocket(
    (url) => url.host === publicHost,
    () => {},
  );
}

async function captureShot({
  page,
  shot,
}: {
  page: Page;
  shot: Shot;
}): Promise<void> {
  await page.goto(shot.route);
  await page.waitForLoadState("networkidle");
  if (shot.preActions) {
    await shot.preActions(page);
  }
  // Wait for the self-hosted fonts so text metrics match the real UI.
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // Let charts and layout settle before the frame.
  await page.waitForTimeout(shot.settleMs ?? 900);

  // Hide the "Preview instance" strip the namespaced backend renders (the
  // namespace only isolates shared redis; it must never appear in a shot).
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[role="status"]')) {
      if (el.textContent?.includes("Preview instance:")) {
        el.setAttribute("style", "display: none");
      }
    }
  });

  const filePath = path.join(OUT_DIR, `${shot.name}.png`);
  if (shot.clipSelector) {
    const element = page.locator(shot.clipSelector).first();
    await element.screenshot({ path: filePath });
    return;
  }
  await page.screenshot({ path: filePath, fullPage: shot.fullPage ?? false });
}
