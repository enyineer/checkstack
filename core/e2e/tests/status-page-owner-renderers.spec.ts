import { Client } from "pg";
import {
  test,
  expect,
  type Page,
} from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext, Browser, Route } from "@playwright/test";
import { e2eDatabaseUrl } from "./support/e2e-database";

/**
 * WP8 A5: the status-page domain widgets (incidents, maintenance, system health,
 * group status, uptime, banner) are drawn by the plugin that OWNS each one, from
 * that plugin's lean public Module Federation remote, NOT by status-page-frontend.
 * The custom-domain public bundle loads no plugin up front, so the only way these
 * widgets (and the incident / maintenance detail pages) can render there is the
 * page naming each owner's remote and the bundle loading it on demand.
 *
 * This spec publishes ONE page with real data and opens it twice:
 *  - the same-origin `/statuspage/view/<slug>` path, and
 *  - the CUSTOM-DOMAIN path: a verified custom domain reached through the
 *    `X-Forwarded-Host` the platform's host routing honors (what an edge proxy
 *    sends), as an anonymous visitor with no admin session,
 * and asserts the five widgets (plus the banner) and a detail page render on
 * both. Real data: a healthy and a failing TCP check produce real runs, an
 * incident (with an update, plus a resolved one) and a maintenance window are
 * created through the API.
 *
 * Boot-once, data-isolated: every entity is namespaced (`NS`).
 */
test.describe.configure({ mode: "serial", timeout: 180_000 });

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const HEALTHY = `Owner Healthy ${NS}`;
const FAILING = `Owner Failing ${NS}`;
const MAINT_SYSTEM = `Owner Maint ${NS}`;
const GROUP = `Owner Group ${NS}`;
const INCIDENT = `Owner incident ${NS}`;
const INCIDENT_UPDATE = `We found the cause ${NS}`;
const RESOLVED_INCIDENT = `Owner resolved incident ${NS}`;
const MAINTENANCE = `Owner maintenance ${NS}`;
const PAGE_TITLE = `Owner Status ${NS}`;
const PAGE_SLUG = `owner-${NS}`;
const CUSTOM_DOMAIN = `status-${NS}.example.com`;

const NAV = 30_000;
/** The e2e backend's own port: the healthy TCP check connects to it. */
const BACKEND_PORT = Number(process.env.CHECKSTACK_E2E_PORT ?? "3100");

const ids = {
  healthy: "",
  failing: "",
  maint: "",
  group: "",
};

async function orpc<T = Record<string, unknown>>({
  request,
  plugin,
  proc,
  input,
  dates = [],
}: {
  request: APIRequestContext;
  plugin: string;
  proc: string;
  input?: unknown;
  /** Top-level input keys that are Dates (the RPC wire marks them in `meta`). */
  dates?: string[];
}): Promise<T> {
  const res = await request.post(`/api/${plugin}/${proc}`, {
    data: {
      json: input ?? {},
      ...(dates.length > 0 ? { meta: dates.map((key) => [1, key]) } : {}),
    },
  });
  const text = await res.text();
  expect(res.ok(), `${plugin}.${proc}: HTTP ${res.status()} ${text}`).toBeTruthy();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return (body.json ?? body) as T;
}

/** Capture a screenshot when SHOTS_DIR is set (CI needs no shots dir). */
async function shot({ page, name }: { page: Page; name: string }): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

/**
 * An anonymous visitor on the CUSTOM DOMAIN: the browser opens
 * `https://<custom domain>/...`, and a route plays the edge proxy in front of
 * the app. It forwards every request to the e2e backend with the
 * `X-Forwarded-Host` the platform's host routing honors, so the backend serves
 * the lean public bundle for that host and the page's own requests (config,
 * the allow-listed public read, the owners' remote assets) all go through the
 * same host, exactly as on a real custom domain.
 */
async function customDomainPage({
  browser,
  baseURL,
}: {
  browser: Browser;
  baseURL: string;
}): Promise<Page> {
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    viewport: { width: 1280, height: 1000 },
    colorScheme: "light",
  });
  await context.route(`https://${CUSTOM_DOMAIN}/**`, async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const response = await route.fetch({
      url: `${baseURL}${url.pathname}${url.search}`,
      headers: { ...request.headers(), "x-forwarded-host": CUSTOM_DOMAIN },
    });
    await route.fulfill({ response });
  });
  return context.newPage();
}

/** An absolute URL on the custom domain. */
const onCustomDomain = (path: string): string =>
  `https://${CUSTOM_DOMAIN}${path}`;

/** Asserts every widget of the seeded page drew, whichever path served it. */
async function expectAllWidgets({ page }: { page: Page }): Promise<void> {
  await expect(page.getByRole("heading", { name: PAGE_TITLE })).toBeVisible({
    timeout: NAV,
  });
  // banner (healthcheck): the rollup of the three systems (one is down), and the
  // group, of which one of two members is down
  await expect(page.getByText("Partial outage", { exact: true })).toHaveCount(2);
  // systemHealth (healthcheck): one row per system, with uptime
  const health = page.locator("section", { hasText: "Systems health" });
  await expect(health.getByText(HEALTHY)).toBeVisible({ timeout: NAV });
  await expect(health.getByText(FAILING)).toBeVisible();
  await expect(health.getByText(/% uptime$/).first()).toBeVisible();
  // groupStatus (healthcheck): the public label + members
  const group = page.locator("section", { hasText: "Core services" });
  await expect(group.getByText(HEALTHY)).toBeVisible();
  // uptime (healthcheck): the hero readout and bars
  const uptime = page.locator("section", { hasText: "Uptime history" });
  await expect(uptime.getByText(/^Uptime (?:on|from) /)).toBeVisible();
  await expect(uptime.getByRole("img").first()).toBeVisible();
  // incidents (incident): the active incident with its update, the resolved row
  const incidents = page.locator("section", { hasText: "Incidents" });
  await expect(incidents.getByText(INCIDENT, { exact: true })).toBeVisible();
  await expect(incidents.getByText(INCIDENT_UPDATE)).toBeVisible();
  await expect(incidents.getByText(RESOLVED_INCIDENT)).toBeVisible();
  // maintenance (maintenance): the in-progress window
  const maintenance = page.locator("section", {
    hasText: "Scheduled maintenance",
  });
  await expect(maintenance.getByText(MAINTENANCE, { exact: true })).toBeVisible();
}

test.describe("status page - owner-contributed renderers (WP8 A5)", () => {
  test("seed real data and publish a page with every domain widget", async ({
    request,
  }) => {
    for (const [key, name] of [
      ["healthy", HEALTHY],
      ["failing", FAILING],
      ["maint", MAINT_SYSTEM],
    ] as const) {
      const system = await orpc<{ id: string }>({
        request,
        plugin: "catalog",
        proc: "createSystem",
        input: { name },
      });
      ids[key] = system.id;
    }
    const group = await orpc<{ id: string }>({
      request,
      plugin: "catalog",
      proc: "createGroup",
      input: { name: GROUP },
    });
    ids.group = group.id;
    for (const systemId of [ids.healthy, ids.failing]) {
      await orpc({
        request,
        plugin: "catalog",
        proc: "addSystemToGroup",
        input: { groupId: ids.group, systemId },
      });
    }

    // Real runs: one check connects to the backend's own port (healthy), one to
    // a closed port (fails).
    await orpc({
      request,
      plugin: "healthcheck",
      proc: "createAndAssign",
      input: {
        configuration: {
          name: `Owner tcp up ${NS}`,
          strategyId: "healthcheck-tcp.tcp",
          config: { host: "127.0.0.1", port: BACKEND_PORT, timeout: 2000 },
          intervalSeconds: 10,
          collectors: [],
        },
        systemId: ids.healthy,
        enabled: true,
      },
    });
    await orpc({
      request,
      plugin: "healthcheck",
      proc: "createAndAssign",
      input: {
        configuration: {
          name: `Owner tcp down ${NS}`,
          strategyId: "healthcheck-tcp.tcp",
          config: { host: "127.0.0.1", port: 1, timeout: 1000 },
          intervalSeconds: 10,
          collectors: [],
        },
        systemId: ids.failing,
        enabled: true,
        stateThresholds: {
          mode: "consecutive",
          healthy: { minSuccessCount: 1 },
          degraded: { minFailureCount: 1 },
          unhealthy: { minFailureCount: 1 },
        },
      },
    });

    const incident = await orpc<{ id: string }>({
      request,
      plugin: "incident",
      proc: "createIncident",
      input: {
        title: INCIDENT,
        severity: "major",
        systemIds: [ids.failing],
        description: "Customers see errors.",
      },
    });
    await orpc({
      request,
      plugin: "incident",
      proc: "addUpdate",
      input: {
        incidentId: incident.id,
        message: INCIDENT_UPDATE,
        statusChange: "identified",
      },
    });
    const resolved = await orpc<{ id: string }>({
      request,
      plugin: "incident",
      proc: "createIncident",
      input: {
        title: RESOLVED_INCIDENT,
        severity: "minor",
        systemIds: [ids.failing],
      },
    });
    await orpc({
      request,
      plugin: "incident",
      proc: "resolveIncident",
      input: { id: resolved.id, message: "Fixed" },
    });

    await orpc({
      request,
      plugin: "maintenance",
      proc: "createMaintenance",
      dates: ["startAt", "endAt"],
      input: {
        title: MAINTENANCE,
        description: "Rolling restart.",
        systemIds: [ids.maint],
        startAt: new Date(Date.now() - 3_600_000).toISOString(),
        endAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    });

    const scope = { systemIds: [ids.failing], includePast: true };
    const page = await orpc<{ id: string }>({
      request,
      plugin: "statuspage",
      proc: "createStatusPage",
      input: { title: PAGE_TITLE, slug: PAGE_SLUG },
    });
    await orpc({
      request,
      plugin: "statuspage",
      proc: "updateStatusPage",
      input: {
        id: page.id,
        draftLayout: [
          {
            id: "b-banner",
            type: "statuspage.banner",
            config: { systemIds: [ids.healthy, ids.failing, ids.maint] },
          },
          {
            id: "b-health",
            type: "statuspage.systemHealth",
            label: "Systems health",
            config: {
              items: [
                { systemId: ids.healthy },
                { systemId: ids.failing },
                { systemId: ids.maint },
              ],
              showUptime: true,
            },
          },
          {
            id: "b-group",
            type: "statuspage.groupStatus",
            config: { groupId: ids.group, label: "Core services" },
          },
          {
            id: "b-uptime",
            type: "statuspage.uptime",
            label: "Uptime history",
            config: { systemId: ids.healthy, days: 7 },
          },
          {
            id: "b-incidents",
            type: "statuspage.incidents",
            label: "Incidents",
            config: scope,
          },
          {
            id: "b-maint",
            type: "statuspage.maintenance",
            label: "Scheduled maintenance",
            config: { systemIds: [ids.maint], includePast: true },
          },
        ],
      },
    });
    await orpc({
      request,
      plugin: "statuspage",
      proc: "publishStatusPage",
      input: { id: page.id },
    });
    await orpc({
      request,
      plugin: "statuspage",
      proc: "setCustomDomain",
      input: { id: page.id, domain: CUSTOM_DOMAIN },
    });

    // DNS ownership cannot be proven in a test; mark the domain verified the way
    // `verifyCustomDomain` does once the TXT record resolves.
    const client = new Client({ connectionString: e2eDatabaseUrl() });
    await client.connect();
    try {
      await client.query(
        `UPDATE plugin_statuspage.status_pages
            SET custom_domain_verified_at = now()
          WHERE custom_domain = $1`,
        [CUSTOM_DOMAIN],
      );
    } finally {
      await client.end();
    }

    // Wait until the checks produced real runs the page can show: the healthy
    // system reads operational, the failing one is down and the uptime widget
    // has bars.
    await expect
      .poll(
        async () => {
          const res = await request.post(
            "/api/statuspage/getPublishedStatusPage",
            { data: { json: { slug: PAGE_SLUG } } },
          );
          if (!res.ok()) return "page not readable";
          const body = (await res.json()) as {
            json?: {
              blocks: Array<{
                id: string;
                data: {
                  bars?: unknown[];
                  systems?: Array<{ label: string; status: string }>;
                } | null;
              }>;
            };
          };
          const blocks = body.json?.blocks ?? [];
          const bars =
            blocks.find((b) => b.id === "b-uptime")?.data?.bars?.length ?? 0;
          const healthy = blocks
            .find((b) => b.id === "b-health")
            ?.data?.systems?.find((sys) => sys.label === HEALTHY)?.status;
          // The failing system is a "down" check on top of an open incident
          // (which alone reads as degraded): the banner (one system of three) rolls up to a partial
          // outage only once the check's first failed run has been recorded.
          const failing = blocks
            .find((b) => b.id === "b-health")
            ?.data?.systems?.find((sys) => sys.label === FAILING)?.status;
          return bars > 0 &&
            healthy === "operational" &&
            failing === "major_outage"
            ? "ready"
            : `bars=${bars} healthy=${healthy} failing=${failing}`;
        },
        { timeout: 90_000, intervals: [2000] },
      )
      .toBe("ready");
  });

  test("same-origin /statuspage/view/<slug> renders every widget", async ({
    browser,
  }, testInfo) => {
    const baseURL = String(testInfo.project.use.baseURL);
    const context = await browser.newContext({
      baseURL,
      storageState: { cookies: [], origins: [] },
      viewport: { width: 1280, height: 1000 },
      colorScheme: "light",
    });
    const page = await context.newPage();
    await page.goto(`/statuspage/view/${PAGE_SLUG}`, { waitUntil: "domcontentloaded" });
    await expectAllWidgets({ page });
    await shot({ page, name: "wp8-status-page-same-origin" });
    await context.close();
  });

  test("the custom domain renders every widget through the owners' remotes", async ({
    browser,
  }, testInfo) => {
    const baseURL = String(testInfo.project.use.baseURL);
    const page = await customDomainPage({ browser, baseURL });
    const loadedRemotes = new Set<string>();
    page.on("request", (req) => {
      const match = req
        .url()
        .match(/\/assets\/plugins\/(@checkstack\/[a-z-]+)\//);
      if (match?.[1]) loadedRemotes.add(match[1]);
    });

    await page.goto(onCustomDomain("/"), { waitUntil: "domcontentloaded" });
    await expectAllWidgets({ page });
    await shot({ page, name: "wp8-status-page-custom-domain" });

    // The widgets came from the owners' lean remotes, not from the bundle.
    expect([...loadedRemotes].toSorted()).toEqual([
      "@checkstack/healthcheck-frontend",
      "@checkstack/incident-frontend",
      "@checkstack/maintenance-frontend",
    ]);

    // The incident detail page is the incident plugin's, loaded from the same
    // remote, reached with a plain link at the host root.
    await page.getByRole("link", { name: INCIDENT, exact: true }).click();
    await expect(page).toHaveURL(/\/incident\/[^/]+$/, { timeout: NAV });
    await expect(page.getByRole("heading", { name: INCIDENT })).toBeVisible({
      timeout: NAV,
    });
    await expect(page.getByText(INCIDENT_UPDATE)).toBeVisible();
    await expect(page.getByText("Customers see errors.")).toBeVisible();
    await shot({ page, name: "wp8-status-page-custom-domain-incident" });

    // And the maintenance detail page.
    await page.goto(onCustomDomain("/"), { waitUntil: "domcontentloaded" });
    await page.getByRole("link", { name: MAINTENANCE, exact: true }).click();
    await expect(page).toHaveURL(/\/maintenance\/[^/]+$/, { timeout: NAV });
    await expect(page.getByRole("heading", { name: MAINTENANCE })).toBeVisible({
      timeout: NAV,
    });
    await expect(page.getByText("Rolling restart.")).toBeVisible();
    // Requests still running through the proxy must not fail a finished test.
    await page.context().unrouteAll({ behavior: "ignoreErrors" });
    await page.context().close();
  });

  test("an unknown detail kind is a neutral not-found, never a blank page", async ({
    browser,
  }, testInfo) => {
    const baseURL = String(testInfo.project.use.baseURL);
    const page = await customDomainPage({ browser, baseURL });
    await page.goto(onCustomDomain("/nothing-owns-this/abc"), {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText("Not found")).toBeVisible({ timeout: NAV });
    // Requests still running through the proxy must not fail a finished test.
    await page.context().unrouteAll({ behavior: "ignoreErrors" });
    await page.context().close();
  });
});
