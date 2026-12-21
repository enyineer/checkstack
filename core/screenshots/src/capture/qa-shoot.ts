import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { extractErrorMessage } from "@checkstack/common";
import { ADMIN, BASE_URL, PUBLIC_ORIGIN } from "../config.ts";
import { openAuthenticatedPage } from "./capture.ts";

/**
 * The generic engine of the pre-release visual QA capture: one page ->
 * full-page PNGs (desktop, phone, dark) plus the console errors and failed
 * requests seen while it loaded. The page list lives in `qa-capture.ts`.
 */

export const QA_OUT_DIR =
  process.env.SHOTS_QA_OUT ?? "/private/tmp/claude-501/s/377673246869/scratchpad/qa";

export const DESKTOP = { width: 1440, height: 900 } as const;
export const PHONE = { width: 375, height: 812 } as const;

export type Variant = "desktop" | "phone" | "dark";
export type Who = "admin" | "limited" | "anon";

export interface QaEntry {
  area: string;
  name: string;
  route: string;
  /** What the page shows (for the manifest). */
  state: string;
  who?: Who;
  /** Default: desktop + phone. */
  variants?: readonly Variant[];
  /** Runs once the page is settled, before the frame (open a menu, switch a tab). */
  pre?: (page: Page) => Promise<void>;
  /** Click each `[role=tab]` in turn and shoot every one. */
  clickTabs?: boolean;
}

export interface ShotRecord {
  area: string;
  file: string;
  route: string;
  variant: Variant;
  state: string;
  who: Who;
  consoleErrors: string[];
  failedRequests: string[];
  flags: string[];
}

export interface FailedEntry {
  area: string;
  name: string;
  route: string;
  reason: string;
}

const FLAG_PATTERNS: readonly [string, RegExp][] = [
  ["error-text", /something went wrong|unexpected error|failed to load|could not load|couldn't load/i],
  ["not-found-text", /page not found|404/i],
  ["no-access-text", /no access|not allowed|don.t have access|permission/i],
  ["loading-text", /\bloading\b/i],
];

async function settle(page: Page): Promise<string[]> {
  const flags: string[] = [];
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  const busy = page.locator(
    ".animate-pulse:visible, [aria-busy='true']:visible, svg.animate-spin:visible",
  );
  try {
    await busy.first().waitFor({ state: "detached", timeout: 25_000 });
  } catch {
    flags.push("never-settled(skeleton/spinner still visible after 25s)");
  }
  await page.waitForTimeout(700);
  return flags;
}

async function hideChrome(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[role="status"]')) {
      if (el.textContent?.includes("Preview instance:")) {
        el.setAttribute("style", "display: none");
      }
    }
  });
}

/** Grow the window to the page's content (the shell scrolls inside <main>). */
async function fitFullPage({
  page,
  base,
}: {
  page: Page;
  base: { width: number; height: number };
}): Promise<string[]> {
  const flags: string[] = [];
  const cap = 10_000;
  for (let i = 0; i < 3; i++) {
    const want = await page.evaluate(() => {
      const doc = document.documentElement.scrollHeight;
      const main = document.querySelector("main");
      if (!main) return doc;
      const chrome = window.innerHeight - main.clientHeight;
      return Math.max(doc, main.scrollHeight + chrome);
    });
    const target = Math.min(Math.max(want, base.height), cap);
    const current = page.viewportSize()?.height ?? base.height;
    if (want > cap) flags.push(`truncated-at-${cap}px(page is ${want}px)`);
    if (Math.abs(target - current) < 4) break;
    await page.setViewportSize({ width: base.width, height: target });
    await page.waitForTimeout(500);
  }
  return flags;
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-|-$/g, "")
    .slice(0, 40);
}

interface Session {
  page: Page;
  context: BrowserContext;
  /** Errors collected since the last drain. */
  drain(): { consoleErrors: string[]; failedRequests: string[] };
}

function watch(page: Page): Session["drain"] {
  let consoleErrors: string[] = [];
  let failedRequests: string[] = [];
  const origin = new URL(PUBLIC_ORIGIN).host;
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const t = msg.text();
      // The mocked live-signal socket and blocked external hosts are harness noise.
      if (/WebSocket|ERR_FAILED|net::ERR_ABORTED/i.test(t) && !/Failed to load resource: the server responded/.test(t)) return;
      consoleErrors.push(t.slice(0, 300));
    }
  });
  page.on("pageerror", (err) => consoleErrors.push(`pageerror: ${err.message.slice(0, 300)}`));
  page.on("requestfailed", (req) => {
    const url = new URL(req.url());
    if (url.host !== origin) return;
    const reason = req.failure()?.errorText ?? "failed";
    if (reason.includes("ERR_ABORTED")) return;
    failedRequests.push(`${req.method()} ${url.pathname} -> ${reason}`);
  });
  page.on("response", (res) => {
    const url = new URL(res.url());
    if (url.host !== origin) return;
    if (res.status() >= 400) {
      failedRequests.push(`${res.request().method()} ${url.pathname}${url.search.slice(0, 60)} -> ${res.status()}`);
    }
  });
  return () => {
    const out = { consoleErrors, failedRequests };
    consoleErrors = [];
    failedRequests = [];
    return out;
  };
}

export interface QaRunner {
  shoot(entries: readonly QaEntry[]): Promise<void>;
  close(): Promise<void>;
  records: ShotRecord[];
  failed: FailedEntry[];
}

interface LimitedUser {
  email: string;
  password: string;
}

export async function createRunner({
  limited,
  baseUrlOverride,
  admin = ADMIN,
}: {
  limited?: LimitedUser;
  baseUrlOverride?: string;
  admin?: { email: string; password: string };
}): Promise<QaRunner> {
  void baseUrlOverride;
  const browser = await chromium.launch();
  const sessions = new Map<string, Session>();
  const records: ShotRecord[] = [];
  const failed: FailedEntry[] = [];
  const only = process.env.SHOTS_QA_ONLY ? new RegExp(process.env.SHOTS_QA_ONLY) : undefined;

  async function session({
    who,
    variant,
  }: {
    who: Who;
    variant: Variant;
  }): Promise<Session> {
    const key = `${who}/${variant}`;
    const existing = sessions.get(key);
    if (existing) return existing;
    const theme = variant === "dark" ? "dark" : "light";
    const viewport = variant === "phone" ? PHONE : DESKTOP;
    const page: Page = await (who === "anon" ? anonPage({ browser, viewport, theme, mobile: variant === "phone" }) : openAuthenticatedPage(browser, {
        viewport,
        theme,
        mobile: variant === "phone",
        deviceScaleFactor: 1,
        credentials: who === "limited" && limited ? limited : admin,
      }));
    const s: Session = { page, context: page.context(), drain: watch(page) };
    sessions.set(key, s);
    return s;
  }

  async function shootOne({
    entry,
    variant,
    suffix,
    action,
  }: {
    entry: QaEntry;
    variant: Variant;
    suffix?: string;
    action?: (page: Page) => Promise<void>;
  }): Promise<void> {
    const who = entry.who ?? "admin";
    const s = await session({ who, variant });
    const { page } = s;
    const base = variant === "phone" ? PHONE : DESKTOP;
    await page.setViewportSize(base);
    s.drain();
    const flags: string[] = [];
    if (action) {
      await action(page);
      flags.push(...(await settle(page)));
    } else {
      await page.goto(entry.route, { waitUntil: "domcontentloaded" });
      flags.push(...(await settle(page)));
      if (entry.pre) {
        await entry.pre(page);
        flags.push(...(await settle(page)));
      }
    }
    await hideChrome(page);
    flags.push(...(await fitFullPage({ page, base })));
    await hideChrome(page);
    const text = await page.evaluate(() => document.body.textContent ?? "").catch(() => "");
    for (const [flag, re] of FLAG_PATTERNS) if (re.test(text)) flags.push(`text-matches:${flag}`);
    const area = path.join(QA_OUT_DIR, "shots", entry.area);
    await mkdir(area, { recursive: true });
    const stem = `${entry.name}${suffix ? `-${suffix}` : ""}-${variant === "phone" ? "phone" : "desktop"}${variant === "dark" ? "-dark" : ""}`;
    const file = path.join(area, `${stem}.png`);
    await page.screenshot({ path: file, fullPage: false });
    const { consoleErrors, failedRequests } = s.drain();
    records.push({
      area: entry.area,
      file: path.relative(path.join(QA_OUT_DIR, "shots"), file),
      route: page.url().replace(PUBLIC_ORIGIN, "").replace(BASE_URL, ""),
      variant,
      state: entry.state + (suffix ? ` (${suffix})` : ""),
      who,
      consoleErrors: [...new Set(consoleErrors)],
      failedRequests: [...new Set(failedRequests)],
      flags,
    });
     
    console.log(`  shot ${entry.area}/${stem}${flags.length > 0 ? "  [" + flags.join("; ") + "]" : ""}`);
  }

  return {
    records,
    failed,
    async shoot(entries) {
      for (const entry of entries) {
        if (only && !only.test(`${entry.area}/${entry.name}`)) continue;
        const variants = entry.variants ?? ["desktop", "phone"];
        for (const variant of variants) {
          try {
            if (entry.clickTabs) {
              const s = await session({ who: entry.who ?? "admin", variant });
              await s.page.setViewportSize(variant === "phone" ? PHONE : DESKTOP);
              await s.page.goto(entry.route, { waitUntil: "domcontentloaded" });
              await settle(s.page);
              const tabs = await s.page.locator('[role="tab"]:visible').allInnerTexts();
              const names = tabs.map((t) => t.trim()).filter(Boolean);
              if (names.length === 0) {
                await shootOne({ entry, variant });
                continue;
              }
              for (const tabName of names) {
                await shootOne({
                  entry,
                  variant,
                  suffix: `tab-${slug(tabName)}`,
                  action: async (page) => {
                    await page.goto(entry.route, { waitUntil: "domcontentloaded" });
                    await settle(page);
                    await page
                      .locator('[role="tab"]:visible')
                      .filter({ hasText: tabName })
                      .first()
                      .click();
                  },
                });
              }
            } else {
              await shootOne({ entry, variant });
            }
          } catch (error) {
            failed.push({
              area: entry.area,
              name: `${entry.name} (${variant})`,
              route: entry.route,
              reason: extractErrorMessage(error).slice(0, 300),
            });
             
            console.warn(`  FAILED ${entry.area}/${entry.name} ${variant}: ${extractErrorMessage(error).slice(0, 160)}`);
          }
        }
      }
    },
    async close() {
      await writeFile(
        path.join(QA_OUT_DIR, `records-${slug(path.basename(QA_OUT_DIR))}-${Date.now()}.json`),
        JSON.stringify({ records, failed }, null, 1),
      );
      await browser.close();
    },
  };
}

async function anonPage({
  browser,
  viewport,
  theme,
  mobile,
}: {
  browser: Browser;
  viewport: { width: number; height: number };
  theme: "light" | "dark";
  mobile: boolean;
}): Promise<Page> {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    isMobile: mobile,
    hasTouch: mobile,
    colorScheme: theme,
    reducedMotion: "reduce",
    baseURL: PUBLIC_ORIGIN,
  });
  const publicHost = new URL(PUBLIC_ORIGIN).host;
  await context.route(
    (url) => url.host !== publicHost,
    (route) => route.abort(),
  );
  await context.route(
    (url) => url.host === publicHost,
    async (route) => {
      const response = await route.fetch({
        url: route.request().url().replace(PUBLIC_ORIGIN, BASE_URL),
        maxRedirects: 0,
      });
      await route.fulfill({ response });
    },
  );
  await context.routeWebSocket(
    (url) => url.host === publicHost,
    () => {},
  );
  await context.addInitScript(
    ([k, v]) => globalThis.localStorage.setItem(k as string, v as string),
    ["checkstack-ui-theme", theme] as const,
  );
  return context.newPage();
}
