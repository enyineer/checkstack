import { hostname } from "node:os";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import { extractErrorMessage } from "@checkstack/common";
import type { CheckstackClient } from "@checkstack/sdk";
import { OUT_DIR } from "../config.ts";
import { signInSession } from "../seed/client.ts";
import { STATUS_PAGE_SLUG } from "../seed/status-page.ts";
import { AI_CHAT_TITLE } from "../seed/ai-chat.ts";
import { UPSTREAM_ORIGIN } from "../seed/release-upstream.ts";
import { openAuthenticatedPage, type PageOptions } from "./capture.ts";
import {
  READY_TIMEOUT,
  dismissTips,
  hidePreviewStrip,
  settle,
  text,
  waitVisible,
} from "./oncall-capture.ts";

/**
 * The "What's new in 1.0" release shots: desktop shots in the light theme at
 * 1440 wide, the best five again in dark, and two phone shots. Each shot waits
 * on a real condition (the content it is about is on screen and nothing is
 * loading), never on a fixed sleep.
 *
 * Ids are looked up by name through the API, so this runs against any instance
 * seeded with `SHOTS_SET=release`, including one held up with `SHOTS_HOLD=1`.
 */

export const RELEASE_OUT_DIR =
  process.env.SHOTS_RELEASE_OUT_DIR ?? path.join(OUT_DIR, "release");

const DESKTOP = { width: 1440, height: 900 } as const;
const PHONE = { width: 390, height: 844 } as const;

type Variant = "light" | "dark" | "mobile";

interface Refs {
  systemId: (name: string) => string;
  teamId: (name: string) => string;
  incidentId: string;
}

interface ReleaseShot {
  /** File stem, numbered in handout order. */
  name: string;
  route: (refs: Refs) => string;
  /** Resolves once the screen shows what the shot is about. */
  ready: (page: Page, refs: Refs) => Promise<void>;
  variants: readonly Variant[];
  /** Frame in a taller window (desktop only), for pages that would be cut off at 900. */
  tallHeight?: number;
  /** Runs once the screen is ready, before the frame (open a tab, scroll). */
  frame?: (page: Page) => Promise<void>;
}

/** Scroll an element of the page into view at the top, under the sticky header. */
async function scrollToTop({
  page,
  locator,
  margin = 90,
}: {
  page: Page;
  locator: ReturnType<Page["locator"]>;
  margin?: number;
}): Promise<void> {
  await locator.evaluate((el, m) => {
    el.style.scrollMarginTop = `${m}px`;
    el.scrollIntoView({ block: "start" });
  }, margin);
  await page.waitForTimeout(300);
}

const SHOTS: readonly ReleaseShot[] = [
  {
    name: "01-home-triage",
    route: () => "/?scope=all",
    ready: async (page) => {
      await waitVisible(text(page, "Needs attention"));
      await waitVisible(text(page, "search-service"));
      await waitVisible(text(page, "Follow up on payments-service"));
    },
    variants: ["light", "dark", "mobile"],
    tallHeight: 1120,
  },
  {
    name: "02-system-overview",
    route: (refs) => `/systems/${refs.systemId("checkout-api")}`,
    ready: async (page) => {
      await waitVisible(text(page, "On call now"));
      await waitVisible(text(page, "Depends on"));
      await waitVisible(page.getByText(/Availability/).first());
    },
    variants: ["light", "dark"],
    tallHeight: 1280,
  },
  {
    // The phone frame starts below the health-check strip, whose sparklines
    // overflow their card at phone width (see the report).
    name: "02p-system-overview-phone",
    route: (refs) => `/systems/${refs.systemId("checkout-api")}`,
    ready: async (page) => {
      await waitVisible(text(page, "On call now"));
    },
    frame: async (page) => {
      await scrollToTop({
        page,
        locator: page.getByText(/Availability . target/).first(),
        margin: 0,
      });
    },
    variants: ["mobile"],
  },
  {
    name: "03-system-signals",
    route: (refs) => `/systems/${refs.systemId("checkout-api")}/signals`,
    ready: async (page) => {
      await waitVisible(text(page, "Checkout API logs").or(text(page, "Logs")));
    },
    frame: async (page) => {
      for (const name of ["Logs", "Metrics", "Traces"]) {
        await page.getByRole("button", { name: new RegExp(`^${name}`) }).first().click();
      }
      await waitVisible(text(page, "Checkout API traces"));
      await settle(page);
    },
    variants: ["light"],
  },
  {
    name: "04-monitors-index",
    route: () => "/monitors",
    ready: async (page) => {
      await waitVisible(text(page, "Health checks"));
      await waitVisible(text(page, "open anomalies"));
    },
    variants: ["light"],
  },
  {
    name: "05-healthcheck-editor",
    route: () => "/health-checks",
    ready: async (page) => {
      await page.getByText("Checkout API health").first().click();
      await waitVisible(text(page, "What to check"));
      await waitVisible(page.getByRole("button", { name: "Test" }).first());
    },
    frame: async (page) => {
      await scrollToTop({
        page,
        locator: page.getByRole("heading", { name: "What to check" }).first(),
        margin: 40,
      });
    },
    variants: ["light", "dark"],
  },
  {
    name: "06-signals-logs",
    route: () => "/signals",
    ready: async (page) => {
      await waitVisible(text(page, "Top patterns"));
      await waitVisible(text(page, "upstream timeout calling payments-service"));
    },
    variants: ["light", "dark"],
    tallHeight: 1150,
  },
  {
    name: "07-signals-metrics",
    route: () => "/signals/metrics",
    ready: async (page) => {
      await page.getByText("http_request_duration_p95").first().click();
      await waitVisible(text(page, /http_request_duration_p95 - Checkout API metrics/));
    },
    variants: ["light"],
  },
  {
    name: "08-signals-traces",
    route: () => "/signals/traces",
    ready: async (page) => {
      await page
        .locator("tr", { hasText: "3 errors" })
        .first()
        .getByText("POST /v1/checkout")
        .click();
      await waitVisible(text(page, "upstream timeout").first());
      await waitVisible(text(page, "payments.Authorize").first());
    },
    variants: ["light"],
  },
  {
    name: "09-anomalies",
    route: () => "/anomalies",
    ready: async (page) => {
      await waitVisible(text(page, "payments-service"));
      await waitVisible(text(page, "+3.1"));
    },
    variants: ["light", "dark"],
  },
  {
    name: "10-problems",
    route: () => "/problems",
    ready: async (page) => {
      await waitVisible(text(page, "SLO breached: checkout-api"));
    },
    variants: ["light"],
  },
  {
    name: "11-problem-detail",
    route: () => "/problems",
    ready: async (page) => {
      await page.getByText("SLO breached: checkout-api").first().click();
      await waitVisible(page.getByRole("heading", { name: /SLO breached: checkout-api/ }).first());
    },
    variants: ["light"],
    tallHeight: 1100,
  },
  {
    name: "12-assistant-panel",
    route: (refs) => `/systems/${refs.systemId("checkout-api")}/incidents`,
    ready: async (page) => {
      await waitVisible(page.getByRole("button", { name: "Assistant" }).first());
      await page.getByRole("button", { name: "Assistant" }).first().click();
      await page.getByRole("combobox").filter({ hasText: "New conversation" }).first().click();
      await page.getByRole("option", { name: AI_CHAT_TITLE }).click();
      await waitVisible(text(page, /Here is a customer-facing update/));
    },
    variants: ["light"],
  },
  {
    name: "13-team-page",
    route: (refs) => `/settings/access/teams?team=${refs.teamId("Payments")}`,
    ready: async (page) => {
      await waitVisible(text(page, "checkout-api"));
      await waitVisible(text(page, "Priya Nair"));
    },
    variants: ["light"],
    tallHeight: 1200,
  },
  {
    name: "14-roles",
    route: () => "/settings/access/roles",
    ready: async (page) => {
      await waitVisible(text(page, "Built-in roles"));
      await waitVisible(text(page, "GitOps deployer"));
    },
    variants: ["light"],
    tallHeight: 1200,
  },
  {
    name: "15-notification-settings",
    route: () => "/settings/notifications/schedule",
    ready: async (page) => {
      await waitVisible(text(page, /quiet hours/i));
    },
    variants: ["light"],
    tallHeight: 1250,
  },
  {
    name: "16-notification-inbox",
    route: () => "/notifications",
    ready: async (page) => {
      await waitVisible(text(page, "Checkout API"));
    },
    variants: ["light"],
  },
  {
    name: "17-connector-setup",
    route: () => "/settings/sign-in/strategy/github",
    ready: async (page) => {
      await waitVisible(text(page, "GitHub OAuth App Setup"));
      await waitVisible(page.getByRole("button", { name: /Test/ }).first());
    },
    variants: ["light"],
    tallHeight: 1350,
  },
  {
    name: "18-backstage-links",
    route: () => "/settings/backstage-links",
    ready: async (page) => {
      await waitVisible(text(page, "component:default/checkout-api"));
    },
    variants: ["light"],
  },
  {
    name: "19-backstage-setup",
    route: () => "/settings/backstage-setup",
    ready: async (page) => {
      await waitVisible(text(page, "Import preview"));
      await page.getByRole("main").getByRole("combobox").first().click();
      await page.getByRole("option", { name: /Acme Backstage/ }).click();
      await waitVisible(text(page, "component:default/ledger-service"));
    },
    variants: ["light"],
    tallHeight: 1100,
  },
  {
    name: "20-storage",
    route: () => "/settings/storage",
    ready: async (page) => {
      await waitVisible(text(page, "Where files are stored"));
      await waitVisible(text(page, "Local folder").first());
    },
    variants: ["light"],
    tallHeight: 1200,
  },
  {
    name: "21-outbound-network",
    route: () => "/settings/outbound-proxy",
    ready: async (page) => {
      await waitVisible(text(page, "Acme Internal Root CA"));
    },
    variants: ["light"],
    tallHeight: 1200,
  },
  {
    name: "21b-outbound-mirrors",
    route: () => "/settings/outbound-proxy",
    ready: async (page) => {
      await page.waitForFunction(() =>
        [...document.querySelectorAll("input")].some((input) =>
          input.value.includes("npm packages via Artifactory"),
        ),
      );
    },
    frame: async (page) => {
      await scrollToTop({
        page,
        locator: page.getByRole("heading", { name: "Mirrors" }).first(),
        margin: 60,
      });
    },
    variants: ["light"],
  },
  {
    name: "22-gitops-providers",
    route: () => "/settings/gitops",
    ready: async (page) => {
      await waitVisible(text(page, "acme-platform/checkstack-config"));
    },
    variants: ["light"],
  },
  {
    name: "23-satellites",
    route: () => "/settings/satellites",
    ready: async (page) => {
      await waitVisible(text(page, "Telemetry pull"));
    },
    variants: ["light"],
  },
  {
    name: "24-plugins",
    route: () => "/settings/plugins",
    ready: async (page) => {
      await waitVisible(text(page, "@checkstack/ai-backend"));
    },
    frame: async (page) => {
      await scrollToTop({
        page,
        locator: page.getByRole("heading", { name: "Plugins", exact: true }).first(),
        margin: 70,
      });
    },
    variants: ["light"],
  },
  {
    name: "25-status-page",
    route: () => `/statuspage/view/${STATUS_PAGE_SLUG}`,
    ready: async (page) => {
      await waitVisible(text(page, "Scheduled maintenance"));
    },
    variants: ["light"],
    tallHeight: 1300,
  },
  {
    name: "26-incident-page",
    route: (refs) => `/incidents/${refs.incidentId}`,
    ready: async (page) => {
      await waitVisible(text(page, "Status updates"));
      await waitVisible(text(page, /Root cause traced to the payments/));
    },
    variants: ["light"],
    tallHeight: 1100,
  },
  {
    name: "27-dashboard",
    route: () => "/dashboards",
    ready: async (page) => {
      await page.getByText("Production overview").first().click();
      await waitVisible(text(page, "Checkout API health"));
      // The latency chart has drawn once its legend shows the mean column.
      await waitVisible(text(page, "Mean"));
      await waitVisible(text(page, "Last"));
    },
    variants: ["light", "dark"],
  },
];

/** The shots share one browser; names that must stay in handout order. */
const VARIANT_OPTIONS: Record<Variant, PageOptions> = {
  light: { viewport: DESKTOP, theme: "light" },
  dark: { viewport: DESKTOP, theme: "dark" },
  mobile: { viewport: PHONE, theme: "light", mobile: true },
};

/** The loopback address of the stand-in upstream and the machine name, shown neutrally. */
async function maskInfrastructure(page: Page): Promise<void> {
  await page.evaluate(
    ({ host, upstream, upstreamHost }) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        let value = node.nodeValue ?? "";
        if (value.includes(upstream)) value = value.replaceAll(upstream, "https://backstage.acme.dev");
        if (value.includes(upstreamHost)) value = value.replaceAll(upstreamHost, "backstage.acme.dev");
        if (value.includes(host)) value = value.replaceAll(host, "checkstack-app-1");
        if (value !== node.nodeValue) node.nodeValue = value;
      }
    },
    {
      host: hostname(),
      upstream: UPSTREAM_ORIGIN,
      upstreamHost: new URL(UPSTREAM_ORIGIN).host,
    },
  );
}

async function resolveRefs({ client }: { client: CheckstackClient }): Promise<Refs> {
  const [systems, teams, incidents] = await Promise.all([
    client.catalog.listSystems(),
    client.auth.getTeams(),
    client.incident.listIncidents({}),
  ]);
  const incident = incidents.items.find((i) => i.title.startsWith("Checkout returning 5xx"));
  if (!incident) throw new Error("Seeded incident not found");
  return {
    systemId: (name) => {
      const found = systems.systems.find((s) => s.name === name);
      if (!found) throw new Error(`Seeded system ${name} not found`);
      return found.id;
    },
    teamId: (name) => {
      const found = teams.find((t) => t.name === name);
      if (!found) throw new Error(`Seeded team ${name} not found`);
      return found.id;
    },
    incidentId: incident.id,
  };
}

async function takeShot({
  page,
  shot,
  refs,
  variant,
}: {
  page: Page;
  shot: ReleaseShot;
  refs: Refs;
  variant: Variant;
}): Promise<string> {
  const size = page.viewportSize();
  try {
    if (shot.tallHeight && size && variant !== "mobile") {
      await page.setViewportSize({ width: size.width, height: shot.tallHeight });
    }
    await page.goto(shot.route(refs));
    await shot.ready(page, refs);
    await dismissTips(page);
    await settle(page);
    await shot.frame?.(page);
    await hidePreviewStrip(page);
    await maskInfrastructure(page);
    // No hover highlight from the last click.
    await page.mouse.move(0, 0);
    const suffix = variant === "light" ? "" : `-${variant}`;
    const file = path.join(RELEASE_OUT_DIR, `${shot.name}${suffix}.png`);
    await page.screenshot({ path: file, fullPage: false });
    return file;
  } finally {
    if (size) await page.setViewportSize(size);
  }
}

export async function captureRelease(): Promise<{
  captured: string[];
  failed: string[];
}> {
  await mkdir(RELEASE_OUT_DIR, { recursive: true });
  const only = process.env.SHOTS_ONLY?.split(",").map((name) => name.trim());
  if (!only) await rm(RELEASE_OUT_DIR, { recursive: true, force: true });
  await mkdir(RELEASE_OUT_DIR, { recursive: true });
  const { client } = await signInSession();
  const refs = await resolveRefs({ client });

  const browser: Browser = await chromium.launch();
  const captured: string[] = [];
  const failed: string[] = [];
  try {
    for (const variant of ["light", "dark", "mobile"] as const) {
      const page = await openAuthenticatedPage(browser, VARIANT_OPTIONS[variant]);
      page.setDefaultTimeout(READY_TIMEOUT);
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
