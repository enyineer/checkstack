import { mkdir, rm } from "node:fs/promises";
import { hostname } from "node:os";
import path from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { extractErrorMessage, resolveRoute } from "@checkstack/common";
import { oncallRoutes } from "@checkstack/oncall-common";
import type { CheckstackClient } from "@checkstack/sdk";
import { OUT_DIR } from "../config.ts";
import { signInSession } from "../seed/client.ts";
import { openAuthenticatedPage, type PageOptions } from "./capture.ts";

/**
 * The on-call feature handout: desktop shots in the light theme, the best of
 * them again in dark, and a few phone shots. Each shot waits on a real
 * condition (the content it is about is on screen and nothing is loading),
 * never on a fixed sleep, and is framed at 1440x900 (390x844 on a phone) at
 * deviceScaleFactor 2.
 *
 * Ids are looked up by name through the API, so this runs against any instance
 * seeded by `seed/oncall.ts`, including one held up with `SHOTS_HOLD=1`.
 */

export const ONCALL_OUT_DIR =
  process.env.SHOTS_ONCALL_OUT_DIR ?? path.join(OUT_DIR, "oncall");

const DESKTOP = { width: 1440, height: 900 } as const;
const PHONE = { width: 390, height: 844 } as const;

type Variant = "light" | "dark" | "mobile";

/** What a shot needs to find its page and prove it has rendered. */
interface Refs {
  scheduleId: (name: string) => string;
  policyId: (name: string) => string;
  pageId: (args: { title: string; status: string }) => string;
  flowId: (name: string) => string;
  systemId: (name: string) => string;
  teamId: (name: string) => string;
}

interface OncallShot {
  /** File stem, numbered in handout order. */
  name: string;
  route: (refs: Refs) => string;
  /** Resolves once the screen shows what the shot is about. */
  ready: (page: Page) => Promise<void>;
  variants: readonly Variant[];
  /** Capture the whole scrollable page rather than the viewport. */
  fullPage?: boolean;
  /** Frame in a taller window (desktop only): the app scrolls inside its shell, so a long form needs height, not fullPage. */
  tallHeight?: number;
  /** Screenshot only this element (CSS selector) instead of the viewport. */
  clip?: string;
  /** Runs once the screen is ready, before the frame (open a tab, scroll). */
  frame?: (page: Page) => Promise<void>;
}

export const READY_TIMEOUT = 30_000;

/** The Payments flagship page the shots are built around. */
const SCHEDULE = "Payments primary";
const POLICY = "Payments critical";
const FLOW = "Critical incident call";
const ESCALATED_PAGE = {
  title: "Checkout API: 5xx error rate above 5%",
  status: "open",
} as const;
const VOICE_ACK_PAGE = {
  title: "Postgres primary: connections at 92% of the limit",
  status: "acknowledged",
} as const;

/** The first VISIBLE match (a phone and a desktop layout can both be in the DOM). */
export const text = (page: Page, value: string | RegExp) =>
  page.getByText(value).filter({ visible: true }).first();



export async function waitVisible(locator: ReturnType<Page["locator"]>): Promise<void> {
  await locator.waitFor({ state: "visible", timeout: READY_TIMEOUT });
}

/** Scroll so a section heading sits just under the page header. */
const scrollToHeading =
  (heading: string) =>
  async (page: Page): Promise<void> => {
    await page
      .getByRole("heading", { name: heading, exact: true })
      .first()
      .evaluate((el) => {
        el.style.scrollMarginTop = "150px";
        el.scrollIntoView({ block: "start" });
      });
    await page.waitForTimeout(300);
  };

/** Zoom the call flow in while every node still fits inside the canvas. */
async function zoomToFill(page: Page): Promise<void> {
  const fits = (): Promise<boolean> =>
    page.evaluate(() => {
      const canvas = document
        .querySelector('[data-testid="flow-canvas"]')
        ?.getBoundingClientRect();
      if (!canvas) return false;
      const nodes = [...document.querySelectorAll(".react-flow__node")].map(
        (n) => n.getBoundingClientRect(),
      );
      const margin = 24;
      return nodes.every(
        (r) =>
          r.left >= canvas.left + margin &&
          r.right <= canvas.right - margin &&
          r.top >= canvas.top + margin &&
          r.bottom <= canvas.bottom - margin,
      );
    });
  const zoomIn = page.locator(".react-flow__controls-zoomin");
  const zoomOut = page.locator(".react-flow__controls-zoomout");
  for (let i = 0; i < 4; i++) {
    await zoomIn.click();
    await page.waitForTimeout(350);
    if (!(await fits())) {
      await zoomOut.click();
      await page.waitForTimeout(350);
      return;
    }
  }
}

const SHOTS: readonly OncallShot[] = [
  {
    name: "01-schedules-overview",
    route: () => resolveRoute(oncallRoutes.routes.schedules),
    ready: async (page) => {
      await waitVisible(text(page, "Platform infrastructure"));
      await waitVisible(text(page, "Storefront web"));
    },
    variants: ["light"],
  },
  {
    name: "02-schedule-timeline",
    route: (refs) =>
      resolveRoute(oncallRoutes.routes.scheduleEdit, {
        scheduleId: refs.scheduleId(SCHEDULE),
      }),
    ready: async (page) => {
      await waitVisible(page.getByTestId("schedule-timeline").first());
      await waitVisible(text(page, "Priya Nair"));
    },
    variants: ["light", "dark", "mobile"],
    frame: scrollToHeading("Next 14 days"),
  },
  {
    name: "03-schedule-layers",
    route: (refs) =>
      resolveRoute(oncallRoutes.routes.scheduleEdit, {
        scheduleId: refs.scheduleId("Platform infrastructure"),
      }),
    ready: async (page) => {
      await waitVisible(page.getByTestId("schedule-timeline").first());
      await waitVisible(text(page, "Out of hours"));
    },
    variants: ["light"],
    frame: scrollToHeading("Next 14 days"),
  },
  {
    name: "04-escalation-policies",
    route: () => resolveRoute(oncallRoutes.routes.policies),
    ready: async (page) => {
      await waitVisible(text(page, POLICY));
      await waitVisible(text(page, "Platform standard"));
    },
    variants: ["light"],
  },
  {
    name: "05-policy-levels",
    route: (refs) =>
      resolveRoute(oncallRoutes.routes.policyEdit, {
        policyId: refs.policyId(POLICY),
      }),
    ready: async (page) => {
      await waitVisible(text(page, "Level 4"));
    },
    variants: ["light", "dark"],
    tallHeight: 2350,
  },
  {
    name: "06-active-pages",
    route: () => resolveRoute(oncallRoutes.routes.pages),
    ready: async (page) => {
      await waitVisible(text(page, ESCALATED_PAGE.title));
      await waitVisible(text(page, "Needs acknowledgement"));
    },
    variants: ["light", "dark", "mobile"],
  },
  {
    name: "07-page-escalated",
    route: (refs) =>
      resolveRoute(oncallRoutes.routes.pageDetail, {
        pageId: refs.pageId(ESCALATED_PAGE),
      }),
    ready: async (page) => {
      await waitVisible(page.getByTestId("page-timeline"));
      await waitVisible(text(page, "Notified level 2"));
    },
    variants: ["light", "dark", "mobile"],
    fullPage: true,
  },
  {
    name: "08-page-acknowledged-by-phone",
    route: (refs) =>
      resolveRoute(oncallRoutes.routes.pageDetail, {
        pageId: refs.pageId(VOICE_ACK_PAGE),
      }),
    ready: async (page) => {
      await waitVisible(page.getByTestId("page-timeline"));
      await waitVisible(text(page, /Hannah Lindqvist acknowledged/));
    },
    variants: ["light"],
    fullPage: true,
  },
  {
    name: "09-page-history",
    route: () => `${resolveRoute(oncallRoutes.routes.pages)}`,
    ready: async (page) => {
      await page.getByRole("button", { name: "History", exact: true }).or(page.getByRole("radio", { name: "History", exact: true })).click();
      await waitVisible(text(page, "Search API: indexer queue stalled"));
    },
    variants: ["light"],
  },
  {
    name: "10-call-flow-editor",
    route: (refs) => `/settings/voice/builder/${refs.flowId(FLOW)}`,
    ready: async (page) => {
      await waitVisible(page.getByTestId("flow-editor"));
      await waitVisible(page.getByTestId("flow-node-ask"));
    },
    variants: ["light", "dark"],
    clip: '[data-testid="flow-canvas"]',
    frame: async (page) => {
      await page
        .getByTestId("flow-canvas")
        .evaluate((el) => el.scrollIntoView({ block: "center" }));
      const fit = page.getByRole("button", { name: "Fit view", exact: true });
      await fit.click();
      await page.waitForTimeout(600);
      await zoomToFill(page);
    },
  },
  {
    name: "10b-call-flow-tidied",
    route: (refs) => `/settings/voice/builder/${refs.flowId(FLOW)}`,
    ready: async (page) => {
      await waitVisible(page.getByTestId("flow-editor"));
      await waitVisible(page.getByTestId("flow-node-ask"));
    },
    variants: ["light", "dark"],
    clip: '[data-testid="flow-canvas"]',
    frame: async (page) => {
      await page.getByRole("button", { name: "Tidy up", exact: true }).click();
      await page.waitForTimeout(600);
      await page
        .getByTestId("flow-canvas")
        .evaluate((el) => el.scrollIntoView({ block: "center" }));
      const fit = page.getByRole("button", { name: "Fit view", exact: true });
      await fit.click();
      await page.waitForTimeout(600);
      await zoomToFill(page);
    },
  },
  {
    name: "11b-speech-library",
    route: () => "/settings/voice",
    ready: async (page) => {
      await page
        .getByRole("link", { name: "Browse the full speech library" })
        .or(page.getByRole("button", { name: "Browse the full speech library" }))
        .click();
      await waitVisible(page.getByTestId("entry-kokoro").first());
    },
    variants: ["light"],
    frame: async (page) => {
      await page
        .getByTestId("entry-kokoro")
        .first()
        .evaluate((el) => {
          el.style.scrollMarginTop = "110px";
          el.scrollIntoView({ block: "start" });
        });
      await page.waitForTimeout(300);
    },
  },
  {
    name: "12-system-on-call",
    route: (refs) => `/systems/${refs.systemId("checkout-api")}`,
    ready: async (page) => {
      await waitVisible(page.getByTestId("oncall-card").first());
    },
    variants: ["light"],
  },
  {
    name: "13-team-on-call",
    route: (refs) => `/settings/access/teams?team=${refs.teamId("Payments")}`,
    ready: async (page) => {
      await waitVisible(page.getByTestId("oncall-card").first());
    },
    variants: ["light"],
    frame: async (page) => {
      await page
        .getByTestId("oncall-card")
        .first()
        .evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(300);
    },
  },
];

/** Hide the preview-instance strip the namespaced backend renders. */
export async function hidePreviewStrip(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[role="status"]')) {
      if (el.textContent?.includes("Preview instance:")) {
        el.setAttribute("style", "display: none");
      }
    }
  });
}

/** The speech library names the machine the backend runs on: show a neutral name. */
export async function maskHostname(page: Page): Promise<void> {
  await page.evaluate((host) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeValue?.includes(host)) {
        node.nodeValue = node.nodeValue.replaceAll(host, "checkstack-app-1");
      }
    }
  }, hostname());
}

/** Close tip banners, which cover the content of a fresh account. */
export async function dismissTips(page: Page): Promise<void> {
  const buttons = page.getByRole("button", { name: /dismiss tip/i });
  for (let i = (await buttons.count()) - 1; i >= 0; i--) {
    await buttons.nth(i).click().catch(() => {});
  }
}

/** Nothing on screen is still loading: no skeleton, no busy region, fonts ready. */
export async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page
    .locator(".animate-pulse, [aria-busy='true']")
    .first()
    .waitFor({ state: "detached", timeout: READY_TIMEOUT })
    .catch(() => {});
}

function lookup<T extends { id: string }>({
  items,
  match,
  what,
}: {
  items: readonly T[];
  match: (item: T) => boolean;
  what: string;
}): string {
  const found = items.find((item) => match(item));
  if (!found) throw new Error(`Seeded ${what} not found`);
  return found.id;
}

async function resolveRefs({
  client,
}: {
  client: CheckstackClient;
}): Promise<Refs> {
  const [schedules, policies, pages, flows, systems, teams] = await Promise.all([
    client.oncall.listSchedules(),
    client.oncall.listPolicies(),
    client.oncall.listPages({ filter: "all", limit: 100 }),
    client.voice.listCallFlows(),
    client.catalog.listSystems(),
    client.auth.getTeams(),
  ]);
  return {
    scheduleId: (name) =>
      lookup({ items: schedules, match: (s) => s.name === name, what: name }),
    policyId: (name) =>
      lookup({ items: policies, match: (p) => p.name === name, what: name }),
    pageId: ({ title, status }) =>
      lookup({
        items: pages,
        match: (p) => p.title === title && p.status === status,
        what: title,
      }),
    flowId: (name) =>
      lookup({ items: flows.flows, match: (f) => f.name === name, what: name }),
    systemId: (name) =>
      lookup({ items: systems.systems, match: (s) => s.name === name, what: name }),
    teamId: (name) =>
      lookup({ items: teams, match: (t) => t.name === name, what: name }),
  };
}

/**
 * Bring the escalation timer of the open pages close, so a page reads "escalates
 * in 4 min". Seeded far out (the paging sweep must not escalate a page behind
 * a shot); it is only pulled in right before the frames that show it.
 */
/**
 * The live seeded world keeps opening pages after the seed: the SLO evaluation
 * breaches the checkout objective about a minute in and pages for it. Shots
 * taken before that disagree with the ones after (a page the light shot never
 * showed appears in the dark one). Wait for it, then let the count settle.
 */
async function waitForPagesToSettle({
  databaseUrl,
}: {
  databaseUrl: string;
}): Promise<void> {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  try {
    for (let attempt = 0; attempt < 144; attempt++) {
      const { rows } = await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM plugin_oncall.pages WHERE title LIKE 'SLO breached%'`,
      );
      if ((rows[0]?.n ?? 0) > 0) {
        console.log(`  the SLO page opened after ${attempt * 5}s`);
        break;
      }
      await sleep(5000);
    }
    await sleep(10_000);
  } finally {
    await pool.end();
  }
}

async function pullInEscalationTimers({
  databaseUrl,
}: {
  databaseUrl: string;
}): Promise<void> {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  try {
    await pool.query(
      `UPDATE plugin_oncall.pages
         SET next_escalation_at = now() + CASE WHEN current_level = 0 THEN interval '12 minutes' ELSE interval '4 minutes' END
       WHERE status = 'open'`,
    );
  } finally {
    await pool.end();
  }
}

async function takeShot({
  page,
  shot,
  refs,
  variant,
}: {
  page: Page;
  shot: OncallShot;
  refs: Refs;
  variant: Variant;
}): Promise<string> {
  const size = page.viewportSize();
  if (shot.tallHeight && size && variant !== "mobile") {
    await page.setViewportSize({ width: size.width, height: shot.tallHeight });
  }
  await page.goto(shot.route(refs));
  await shot.ready(page);
  await dismissTips(page);
  await settle(page);
  await shot.frame?.(page);
  await hidePreviewStrip(page);
  await maskHostname(page);
  const suffix = variant === "light" ? "" : `-${variant}`;
  const file = path.join(ONCALL_OUT_DIR, `${shot.name}${suffix}.png`);
  await (shot.clip
    ? page.locator(shot.clip).first().screenshot({ path: file })
    : page.screenshot({ path: file, fullPage: shot.fullPage ?? false }));
  if (size) await page.setViewportSize(size);
  return file;
}

const VARIANT_OPTIONS: Record<Variant, PageOptions> = {
  light: { viewport: DESKTOP, theme: "light" },
  dark: { viewport: DESKTOP, theme: "dark" },
  mobile: { viewport: PHONE, theme: "light", mobile: true },
};

export async function captureOncall({
  databaseUrl,
}: {
  databaseUrl: string;
}): Promise<{ captured: string[]; failed: string[] }> {
  await rm(ONCALL_OUT_DIR, { recursive: true, force: true });
  await mkdir(ONCALL_OUT_DIR, { recursive: true });
  const only = process.env.SHOTS_ONLY?.split(",").map((name) => name.trim());
  const { client } = await signInSession();
  const refs = await resolveRefs({ client });
  await waitForPagesToSettle({ databaseUrl });
  await pullInEscalationTimers({ databaseUrl });

  const browser: Browser = await chromium.launch();
  const captured: string[] = [];
  const failed: string[] = [];
  try {
    for (const variant of ["light", "dark", "mobile"] as const) {
      const page = await openAuthenticatedPage(browser, VARIANT_OPTIONS[variant]);
      for (const shot of SHOTS) {
        if (!shot.variants.includes(variant)) continue;
        if (only && !only.some((name) => shot.name.startsWith(name))) continue;
        const label = `${shot.name} (${variant})`;
        try {
          await takeShot({ page, shot, refs, variant });
          captured.push(label);
          console.log(`  captured ${label}`);
        } catch (error) {
          failed.push(label);
          console.warn(`  FAILED ${label}: ${extractErrorMessage(error)}`);
        }
      }
      await page.context().close();
    }
  } finally {
    await browser.close();
  }
  return { captured, failed };
}
