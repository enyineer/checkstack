import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
  type Route,
} from "@playwright/test";
import { z } from "zod";
import { extractErrorMessage } from "@checkstack/common";
import { ADMIN, BASE_URL, PUBLIC_ORIGIN, REPO_ROOT } from "../config.ts";
import { openAuthenticatedPage } from "./capture.ts";

/**
 * The generic engine of the pre-release visual QA capture: one page ->
 * full-page PNGs (desktop, phone, dark) plus the console errors and failed
 * requests seen while it loaded. The page list lives in `qa-capture.ts`.
 */

export const QA_OUT_DIR = process.env.SHOTS_QA_OUT ?? path.join(REPO_ROOT, ".screenshots", "qa");

export const DESKTOP = { width: 1440, height: 900 } as const;
export const PHONE = { width: 390, height: 844 } as const;

/**
 * desktop 1440, phone 390, dark (desktop), and the extra widths of the most used
 * pages: 320 (smallest phone), 768 (tablet portrait), 1024 (small laptop).
 */
export type Variant = "desktop" | "phone" | "dark" | "w320" | "w768" | "w1024";

export const VIEWPORTS: Record<Variant, { width: number; height: number; mobile: boolean; theme: "light" | "dark" }> = {
  desktop: { ...DESKTOP, mobile: false, theme: "light" },
  dark: { ...DESKTOP, mobile: false, theme: "dark" },
  phone: { ...PHONE, mobile: true, theme: "light" },
  w320: { width: 320, height: 700, mobile: true, theme: "light" },
  w768: { width: 768, height: 1024, mobile: false, theme: "light" },
  w1024: { width: 1024, height: 768, mobile: false, theme: "light" },
};

/** How a page's own data requests are handled, to shoot loading and failed states. */
export interface Intercept {
  /** Plugin ids whose `/api/<plugin>/` requests are affected. */
  plugins: readonly string[];
  /** hang = never answered (skeletons stay), error = HTTP 500, abort = connection refused. */
  mode: "hang" | "error" | "abort";
}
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
  /**
   * Runs before the page loads: request stubs (`page.route`), fixture answers.
   * The returned function undoes it; page routes are always removed.
   */
  setup?: (page: Page) => Promise<(() => Promise<void> | void) | void>;
  /** Keep waiting this long before the frame (a failure that shows only after every retry). */
  waitMs?: number;
  /** Shoot the window as it is, do not grow it to the page (spotlights, sticky bars, focus). */
  fixedWindow?: boolean;
  /** Runs once the page is settled, before the frame (open a menu, switch a tab). */
  pre?: (page: Page) => Promise<void>;
  /** Click each `[role=tab]` in turn and shoot every one. */
  clickTabs?: boolean;
  /** Dialog/overlay component files (repo-relative) this shot shows (coverage). */
  covers?: readonly string[];
  /** Loading / failed-query states: affect the page's own data requests. */
  intercept?: Intercept;
  /** Open the page with this query string appended (kiosk, filters). */
  /** Interaction-driven shots (crawler): short settle, no window growth. */
  fast?: boolean;
  kind?: "route" | "dialog" | "state" | "result" | "public";
}

export interface ShotRecord {
  area: string;
  file: string;
  route: string;
  variant: Variant;
  state: string;
  who: Who;
  name: string;
  consoleErrors: string[];
  failedRequests: string[];
  flags: string[];
  /** Horizontal overflow of the document or of <main> (px over), if any. */
  overflowX?: string;
  /** Text clipped by overflow:hidden without an ellipsis. */
  clipped: string[];
  /** Visible elements outside the viewport horizontally. */
  offscreen: string[];
  kind: string;
  covers: string[];
  width: number;
  overlayText: string[];
}

export interface FailedEntry {
  area: string;
  name: string;
  route: string;
  reason: string;
}

const FLAG_PATTERNS: readonly [string, RegExp][] = [
  ["error-text", /something went wrong|unexpected error|failed to load|could not load|couldn't load/i],
  ["not-found-text", /page not found/i],
  // The words of the refusal itself: ordinary text ("with your permissions") is no flag.
  ["no-access-text", /access denied|(do not|don.t) have (access|permission)|not allowed to/i],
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

/**
 * Failed-query shots: queries retry with a back-off before they give up, so
 * wait until the page actually shows its error state (or 45 s).
 */
async function errorSettle(page: Page): Promise<string[]> {
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    const text = await page.evaluate(() => document.body.textContent ?? "").catch(() => "");
    const spinning = await page.locator("svg.animate-spin:visible").count().catch(() => 0);
    if (spinning === 0 && /couldn.t load|failed to|something went wrong|unable to|try again|retry|error|could not/i.test(text)) break;
    await page.waitForTimeout(1000);
  }
  await page.waitForTimeout(700);
  return Date.now() >= deadline ? ["error-state-never-appeared(45s)"] : [];
}

/** Crawler shots: the overlay is already open, only let it paint. */
async function fastSettle(page: Page): Promise<string[]> {
  await page.waitForTimeout(450);
  return [];
}

/** Loading shots: the data requests hang on purpose, so only wait for paint. */
async function holdSettle(page: Page): Promise<string[]> {
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await page.waitForTimeout(1500);
  return [];
}

const analysisSchema = z.object({
  overflowX: z.string().optional(),
  clipped: z.array(z.string()),
  offscreen: z.array(z.string()),
  overlayText: z.array(z.string()),
});

type Analysis = z.infer<typeof analysisSchema>;

/** Runs in the page: layout problems of the frame (overflow, clipped text, off-screen elements). */
const ANALYZE_SCRIPT = String.raw`(() => {
  const iw = window.innerWidth;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && cs.opacity !== "0";
  };
  const label = (el) => {
    const t = (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 50);
    return el.tagName.toLowerCase() + (t ? " \"" + t + "\"" : "");
  };
  let overflowX;
  const doc = document.documentElement;
  if (doc.scrollWidth > iw + 1) overflowX = "document " + doc.scrollWidth + "px > viewport " + iw + "px";
  const main = document.querySelector("main");
  if (!overflowX && main && main.scrollWidth > main.clientWidth + 1) overflowX = "main " + main.scrollWidth + "px > " + main.clientWidth + "px";
  const clipped = [];
  const offscreen = [];
  const scrollsX = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).overflowX !== "visible") {
        const r = p.getBoundingClientRect();
        if (r.right <= iw + 2 && r.left >= -2) return true;
      }
    }
    return false;
  };
  for (const el of document.querySelectorAll("body *")) {
    if (clipped.length >= 8 && offscreen.length >= 8) break;
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent || "").trim() !== "");
    const interactive = /^(BUTTON|A|INPUT|SELECT|TEXTAREA|IMG)$/.test(el.tagName);
    if (!hasText && !interactive) continue;
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (offscreen.length < 8 && (r.right > iw + 2 || r.left < -2) && !scrollsX(el) && !el.closest("[aria-hidden='true'], .sr-only")) {
      offscreen.push(label(el) + " x=" + Math.round(r.left) + ".." + Math.round(r.right));
    }
    const cs = getComputedStyle(el);
    if (clipped.length < 8 && hasText && (cs.overflowX === "hidden" || cs.overflowX === "clip") && cs.textOverflow !== "ellipsis" && !/^[1-9]/.test(cs.getPropertyValue("-webkit-line-clamp")) && el.scrollWidth > el.clientWidth + 1 && !el.closest(".sr-only")) {
      clipped.push(label(el) + " " + el.scrollWidth + ">" + el.clientWidth);
    }
  }
  const overlayText = [...document.querySelectorAll("[role=dialog], [role=alertdialog], [role=menu], [data-radix-popper-content-wrapper], [data-state=open][role=listbox]")]
    .filter((el) => visible(el))
    .map((el) => (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 1500));
  return { overflowX, clipped, offscreen, overlayText };
})()`;

/** Layout problems of the frame: overflow, clipped text, elements off-screen. */
async function analyze(page: Page): Promise<Analysis> {
  const empty: Analysis = { clipped: [], offscreen: [], overlayText: [] };
  try {
    const result: unknown = await page.evaluate(ANALYZE_SCRIPT);
    const parsed = analysisSchema.safeParse(result);
    return parsed.success ? parsed.data : empty;
  } catch {
    return empty;
  }
}

async function hideChrome(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[role="status"]')) {
      if (el.textContent?.includes("Preview copy:")) {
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
  /** `lanes`: shoot the variants (desktop, phone, dark, ...) side by side. Only for entries that change no shared state. */
  shoot(entries: readonly QaEntry[], options?: { lanes?: boolean }): Promise<void>;
  /** The long-lived page of one identity and viewport (log in once, reuse). */
  page(input: { who: Who; variant: Variant }): Promise<Page>;
  /** Shoot the CURRENT page state after `action` ran (dynamic, interaction-driven shots). */
  capture(input: { entry: QaEntry; variant: Variant; action: (page: Page) => Promise<void> }): Promise<void>;
  close(): Promise<void>;
  records: ShotRecord[];
  failed: FailedEntry[];
}

interface LimitedUser {
  email: string;
  password: string;
}

export async function createRunner({
  label = "run",
  limited,
  baseUrlOverride,
  admin = ADMIN,
}: {
  /** Names the records file of this phase (`records-<label>.json`). */
  label?: string;
  limited?: LimitedUser;
  baseUrlOverride?: string;
  admin?: { email: string; password: string };
}): Promise<QaRunner> {
  void baseUrlOverride;
  const browser = await chromium.launch();
  const sessions = new Map<string, Session>();
  const records: ShotRecord[] = [];
  const failed: FailedEntry[] = [];
  const target = path.join(QA_OUT_DIR, `records-${label}.json`);
  /** Written after every few shots, so an interrupted run keeps its records. */
  let sinceFlush = 0;
  let writing: Promise<void> = Promise.resolve();
  const flush = (): Promise<void> => {
    writing = writing.then(writeRecords);
    return writing;
  };
  const writeRecords = async (): Promise<void> => {
    sinceFlush = 0;
    let merged = { records, failed };
    if (only) {
      try {
        const prev = JSON.parse(await readFile(target, "utf8")) as typeof merged;
        const fresh = new Set(records.map((r) => r.file));
        merged = { records: [...prev.records.filter((r) => !fresh.has(r.file)), ...records], failed: [...new Map([...prev.failed, ...failed].map((f) => [`${f.name}|${f.route}`, f])).values()] };
      } catch {
        // no previous file
      }
    }
    await writeFile(target, JSON.stringify(merged));
  };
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
    const vp = VIEWPORTS[variant];
    const theme = vp.theme;
    const viewport = { width: vp.width, height: vp.height };
    const page: Page = await (who === "anon" ? anonPage({ browser, viewport, theme, mobile: vp.mobile }) : openAuthenticatedPage(browser, {
        viewport,
        theme,
        mobile: vp.mobile,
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
    const vp = VIEWPORTS[variant];
    const base = { width: vp.width, height: vp.height };
    await page.setViewportSize(base);
    s.drain();
    const flags: string[] = [];
    const held = entry.intercept;
    const handler = held
      ? async (route: Route) => {
          if (held.mode === "error") {
            await route.fulfill({
              status: 500,
              contentType: "application/json",
              body: JSON.stringify({ code: "INTERNAL_SERVER_ERROR", message: "Simulated failure for the QA capture" }),
            });
          }
          if (held.mode === "abort") await route.abort("connectionrefused");
          // hang: the request is never answered, so skeletons stay on screen
        }
      : undefined;
    const patterns = held ? held.plugins.map((id) => (id === "*" ? "**/api/**" : `**/api/${id}/**`)) : [];
    const settleNow = entry.fast ? fastSettle : held?.mode === "hang" || held?.mode === "abort" ? holdSettle : held?.mode === "error" ? errorSettle : settle;
    let undo: (() => Promise<void> | void) | void = undefined;
    try {
      if (entry.setup) undo = await entry.setup(page);
      if (handler) for (const pattern of patterns) await page.route(pattern, handler);
      if (action) {
        await action(page);
        flags.push(...(await settleNow(page)));
      } else {
        await page.goto(entry.route, { waitUntil: "domcontentloaded" });
        flags.push(...(await settleNow(page)));
        if (entry.pre) {
          await entry.pre(page);
          flags.push(...(await settleNow(page)));
        }
      }
      if (entry.waitMs) await page.waitForTimeout(entry.waitMs);
      await hideChrome(page);
      if (!entry.fast && !entry.fixedWindow) flags.push(...(await fitFullPage({ page, base })));
      await hideChrome(page);
      const text = await page.locator("body").ariaSnapshot({ timeout: 5000 }).catch(() => "");
      if (!held) for (const [flag, re] of FLAG_PATTERNS) if (re.test(text)) flags.push(`text-matches:${flag}`);
      const analysis = await analyze(page);
      const area = path.join(QA_OUT_DIR, entry.area);
      await mkdir(area, { recursive: true });
      const stem = `${entry.name}${suffix ? `-${suffix}` : ""}-${variant}`;
      const file = path.join(area, `${stem}.png`);
      await page.screenshot({ path: file, fullPage: false });
      const { consoleErrors, failedRequests } = s.drain();
      records.push({
        area: entry.area,
        file: path.relative(QA_OUT_DIR, file),
        name: entry.name,
        route: page.url().replace(PUBLIC_ORIGIN, "").replace(BASE_URL, ""),
        variant,
        state: entry.state + (suffix ? ` (${suffix})` : ""),
        who,
        consoleErrors: [...new Set(consoleErrors)],
        failedRequests: [...new Set(failedRequests)],
        flags,
        overflowX: analysis.overflowX,
        clipped: analysis.clipped,
        offscreen: analysis.offscreen,
        kind: entry.kind ?? "route",
        covers: [...(entry.covers ?? [])],
        width: vp.width,
        overlayText: analysis.overlayText,
      });
      if (++sinceFlush >= 8) await flush();
      console.log(`  shot ${entry.area}/${stem}${flags.length > 0 ? "  [" + flags.join("; ") + "]" : ""}`);
    } finally {
      if (handler) for (const pattern of patterns) await page.unroute(pattern, handler).catch(() => {});
      if (entry.setup) {
        await undo?.();
        await page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {});
      }
    }
  }

  const runner: QaRunner = {
    records,
    failed,
    async page(input) {
      const s = await session(input);
      return s.page;
    },
    async capture({ entry, variant, action }) {
      try {
        await shootOne({ entry, variant, action });
      } catch (error) {
        failed.push({ area: entry.area, name: `${entry.name} (${variant})`, route: entry.route, reason: extractErrorMessage(error).slice(0, 300) });
        console.warn(`  FAILED ${entry.area}/${entry.name} ${variant}: ${extractErrorMessage(error).slice(0, 160)}`);
      }
    },
    async shoot(entries, { lanes = false } = {}) {
      if (lanes) {
        const variants = [...new Set(entries.flatMap((entry) => variantsOf(entry)))];
        await Promise.all(variants.map((variant) => runner.shoot(entries.filter((entry) => variantsOf(entry).includes(variant)).map((entry) => ({ ...entry, variants: [variant] })))));
        return;
      }
      for (const entry of entries) {
        if (only && !only.test(`${entry.area}/${entry.name}`)) continue;
        const variants = variantsOf(entry);
        for (const variant of variants) {
          try {
            if (entry.clickTabs) {
              const s = await session({ who: entry.who ?? "admin", variant });
              await s.page.setViewportSize(VIEWPORTS[variant]);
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
      await flush();
      await browser.close();
    },
  };
  return runner;
}

function variantsOf(entry: QaEntry): readonly Variant[] {
  return entry.variants ?? ["desktop", "phone"];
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
      try {
        const response = await route.fetch({
          url: route.request().url().replace(PUBLIC_ORIGIN, BASE_URL),
          maxRedirects: 0,
          timeout: 90_000,
        });
        await route.fulfill({ response });
      } catch {
        // a request that outlives the timeout fails the page request, not the run
        await route.abort().catch(() => {});
      }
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
