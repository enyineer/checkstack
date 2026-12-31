import { readFileSync } from "node:fs";
import path from "node:path";
import type { APIRequestContext, Page } from "@playwright/test";
import { misalignedControlRows } from "@checkstack/test-dom-setup/control-rows";
import { test, expect, seedOncePerWorker } from "@checkstack/test-utils-frontend/playwright";

/**
 * The page frame, on every route of the app.
 *
 * - Nothing makes a page wider than a phone (390 and 320 px), with names that
 *   have no place to break: a URL, a long id. The routes come from the route
 *   baseline, so a new page is covered the day it is added.
 * - Controls side by side in a row (search, select, button group, switch) sit on
 *   one line, on every page.
 * - The title is the first thing under the top bar (no empty row).
 * - The entry of the open settings page is on the screen.
 * - The header of a detail page keeps one order: name, status, main button.
 * - A page whose object is missing says so and offers its list.
 *
 * Data: one system, incident, maintenance, health check, secret, SLO, status
 * page and environment with long names, unique to this run.
 */

const NAV = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
/** Longer than any name of the QA seed (59 characters), and it cannot wrap at a space. */
const LONG = `https://checkout-api.eu-central-1.internal.acme.example/health/ready?probe=deep&run=${NS}`;

interface BaselineRoute {
  id: string;
  path: string;
  chrome: string;
}

const BASELINE = JSON.parse(
  readFileSync(
    path.resolve(import.meta.dirname, "../../../scripts/fixtures/route-baseline.json"),
    "utf8",
  ),
) as { routes: BaselineRoute[] };

const STATIC_ROUTES = [
  "/",
  "/monitors",
  "/explore",
  "/settings",
  ...BASELINE.routes
    .filter((route) => route.chrome === "app" && !route.path.includes("/:"))
    .map((route) => route.path),
];

async function orpc<T = { id: string }>({
  request,
  procedure,
  input,
  dates = [],
}: {
  request: APIRequestContext;
  /** `plugin/procedure`. */
  procedure: string;
  input: unknown;
  /** Top-level keys that are dates. */
  dates?: string[];
}): Promise<T> {
  const response = await request.post(`/api/${procedure}`, {
    data: { json: input, meta: dates.map((key) => [1, key]) },
  });
  expect(
    response.ok(),
    `${procedure}: HTTP ${response.status()} ${await response.text().catch(() => "")}`,
  ).toBeTruthy();
  const body = (await response.json()) as { json?: T };
  return (body.json ?? body) as T;
}

/** How much wider than the screen the page's content is, and the first element that is. */
async function overflow({ page }: { page: Page }): Promise<string | undefined> {
  return page.evaluate(() => {
    const doc = document.documentElement;
    // `<main>` cuts off what is too wide, so the page does not scroll, but the
    // reader loses the end of it: that counts as well.
    const main = document.querySelector("main");
    const extra = Math.max(
      doc.scrollWidth - doc.clientWidth,
      main ? main.scrollWidth - main.clientWidth : 0,
    );
    if (extra <= 0) return;
    const clipped = (node: Element): boolean => {
      for (let at = node.parentElement; at && at !== main && at !== doc; at = at.parentElement) {
        if (getComputedStyle(at).overflowX !== "visible") return true;
      }
      return false;
    };
    const wide = [...document.querySelectorAll("body *")].find(
      (node) => node.getBoundingClientRect().right > doc.clientWidth + 0.5 && !clipped(node),
    );
    return `${extra}px, <${wide?.tagName.toLowerCase()} class="${wide?.getAttribute("class")}">`;
  });
}

async function openSettled({ page, to }: { page: Page; to: string }): Promise<void> {
  await page.goto(to, { waitUntil: "domcontentloaded", timeout: NAV });
  await expect(page.locator("main :is(h1, h2, h3)").first()).toBeVisible({ timeout: NAV });
  // Live pages keep a stream open, so a quiet network is a hope, not a rule.
  await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
}

test.describe("page frame", () => {
  const detail: string[] = [];
  let incidentPath = "";

  const seedOnce = seedOncePerWorker();
  test.beforeAll(async ({ request }) => {
    await seedOnce(async () => {
      const system = await orpc({ request, procedure: "catalog/createSystem", input: { name: LONG } });
      const environment = await orpc({
        request,
        procedure: "catalog/createEnvironment",
        // At most 90 characters: the unique part first, or it is cut off.
        input: { name: `https://${NS}.${LONG.slice(8)}`.slice(0, 90) },
      });
      const incident = await orpc({
        request,
        procedure: "incident/createIncident",
        input: { title: LONG, severity: "major", systemIds: [system.id] },
      });
      const maintenance = await orpc({
        request,
        procedure: "maintenance/createMaintenance",
        dates: ["startAt", "endAt"],
        input: {
          title: LONG,
          systemIds: [system.id],
          startAt: new Date(Date.now() - 3_600_000).toISOString(),
          endAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
      });
      const check = await orpc<{ configurationId?: string; id?: string }>({
        request,
        procedure: "healthcheck/createConfiguration",
        input: {
          name: LONG,
          strategyId: "healthcheck-tcp.tcp",
          config: { host: "127.0.0.1", port: 1, timeout: 1000 },
          intervalSeconds: 3600,
          collectors: [],
        },
      });
      const secret = `FRAME_${NS.replaceAll("-", "_").toUpperCase()}_WITH_A_VERY_LONG_NAME_FOR_A_PHONE`;
      await orpc({ request, procedure: "secrets/createSecret", input: { name: secret, value: "x" } });
      const statusPage = await orpc({
        request,
        procedure: "statuspage/createStatusPage",
        input: { title: LONG, slug: `frame-${NS}` },
      });
      incidentPath = `/incidents/${incident.id}`;
      detail.push(
        `/systems/${system.id}`,
        ...["checks", "slos", "incidents", "dependencies", "settings"].map(
          (tab) => `/systems/${system.id}/${tab}`,
        ),
        `/systems/environments/${environment.id}`,
        incidentPath,
        `${incidentPath}/edit`,
        `/maintenance/${maintenance.id}`,
        `/maintenance/${maintenance.id}/edit`,
        `/health-checks/${check.id}`,
        `/health-checks/${check.id}/runs`,
        `/settings/secrets/secret/${secret}`,
        `/status-pages/${statusPage.id}`,
      );
    });
  });

  for (const width of [768, 390, 320]) {
    // A few groups, so one slow page does not cost the whole list.
    const GROUPS = 4;
    for (let group = 0; group < GROUPS; group += 1) {
      test(`no page is wider than ${width}px (${group + 1} of ${GROUPS})`, async ({ page }) => {
        test.setTimeout(300_000);
        await page.setViewportSize({ width, height: 844 });
        const wide: string[] = [];
        for (const to of [...STATIC_ROUTES, ...detail].filter((_, at) => at % GROUPS === group)) {
          await openSettled({ page, to });
          const found = await overflow({ page });
          if (found) wide.push(`${to}: ${found}`);
        }
        expect(wide).toEqual([]);
      });
    }
  }

  for (let group = 0; group < 4; group += 1) {
    test(`controls side by side sit on one line (${group + 1} of 4)`, async ({ page }) => {
      test.setTimeout(300_000);
      await page.setViewportSize({ width: 1440, height: 900 });
      const uneven: string[] = [];
      for (const to of [
        ...STATIC_ROUTES,
        "/settings/developer-tools?view=endpoints",
        ...detail,
      ].filter((_, at) => at % 4 === group)) {
        await openSettled({ page, to });
        for (const found of await page.evaluate(misalignedControlRows)) uneven.push(`${to}: ${found}`);
      }
      expect(uneven).toEqual([]);
    });
  }

  test("the title is the first thing under the top bar", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    // Pages at the root of the menu: they have no breadcrumb, so no row for one.
    for (const to of ["/systems", "/incidents", "/problems", "/automations"]) {
      await openSettled({ page, to });
      const gap = await page.evaluate(() => {
        const bar = document.querySelector("header")?.getBoundingClientRect();
        const title = document.querySelector("main h1")?.getBoundingClientRect();
        return bar && title ? title.top - bar.bottom : Number.NaN;
      });
      expect(gap, to).toBeLessThan(40);
    }
  });

  test("the entry of the open settings page is on the screen", async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openSettled({ page, to: "/settings/profile" });
    const nav = page.getByRole("navigation", { name: "Settings sections" });
    await expect(nav).toBeVisible({ timeout: NAV });
    const hrefs = await nav
      .locator("a[href^='/settings/']")
      .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
    expect(hrefs.length).toBeGreaterThan(15);
    for (const href of hrefs) {
      await openSettled({ page, to: href });
      await expect(nav.locator("[aria-current='page']"), href).toBeInViewport({ timeout: NAV });
    }
  });

  test("a detail page reads name, status, main button", async ({ page }) => {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await openSettled({ page, to: incidentPath });
      await expect(page.getByRole("button", { name: "Resolve" })).toHaveCount(1);
      const order = await page.evaluate(() => {
        const main = document.querySelector("main") as HTMLElement;
        const name = main.querySelector("h1") as HTMLElement;
        const status = main.querySelector("[data-status]") as HTMLElement;
        const button = [...main.querySelectorAll("button")].find((node) =>
          node.textContent?.includes("Resolve"),
        ) as HTMLElement;
        const steps: [Node, Node][] = [
          [name, status],
          [status, button],
        ];
        return steps.every(
          ([first, next]) =>
            (first.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
        );
      });
      expect(order).toBe(true);
    }
  });

  test("a missing object: its own text, its list, no star and no freshness", async ({ page }) => {
    await page.goto(`/incidents/${crypto.randomUUID()}`);
    await expect(
      page.getByRole("heading", { name: "Incident not found", level: 1 }),
    ).toBeVisible({ timeout: NAV });
    await expect(page.getByRole("button", { name: /^Star(red)?$/ })).toHaveCount(0);
    await expect(page.getByText(/^(Live|Updated )/)).toHaveCount(0);
    await page.getByRole("link", { name: "Back to incidents" }).click();
    await expect(page).toHaveURL(/\/incidents$/, { timeout: NAV });
  });
});
