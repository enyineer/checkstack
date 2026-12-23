import { queryRows } from "./pg-rows.ts";
import type { CheckstackClient } from "@checkstack/sdk";
import pg from "pg";
import { FIXTURE_URL, startFixture, type Fixture, type FixtureAnswer } from "./qa-fixture.ts";

/**
 * The part of the QA world the product itself produces: one system whose checks
 * really run against the local fixture service, and automations a real incident
 * triggers. The failing runs, their recorded reasons, the problem they open
 * (with its "then and now") and the run steps are all written by the backend.
 */

export const LIVE_SYSTEM = "orders-api";
export const LIVE_CHECKS = {
  http: "Orders API",
  steps: "Place an order (multi-step)",
  down: "Orders database port",
  browser: "Order in the shop (browser)",
} as const;
export const LIVE_AUTOMATIONS = {
  recheck: "Re-check a system when an incident opens",
  stop: "Post a new incident to the war room",
  rerun: "Run the Orders API checks now",
} as const;

const PATHS = ["/cart", "/pay", "/orders", "/stock", "/login"] as const;
/** At open: three requests fail. */
const AT_OPEN: Record<string, FixtureAnswer> = {
  "/pay": { status: 503, body: { error: "upstream timeout" } },
  "/orders": { status: 500, body: { error: "database unavailable" } },
  "/stock": { status: 503, body: { error: "upstream timeout" } },
};
/** Now: /stock recovered, /orders changed its status, /login is new. */
export const FIXTURE_NOW: Record<string, FixtureAnswer> = {
  "/pay": { status: 503, body: { error: "upstream timeout" } },
  "/orders": { status: 502, body: { error: "bad gateway" } },
  "/stock": { status: 200, body: { items: 412 } },
  "/login": { status: 429, body: { error: "too many requests" } },
  "/api/login": { status: 200, body: { token: "demo-session-token", user: "monitor" } },
  "/api/cart": { status: 201, body: { cartId: "c-1042", total: 59.9 } },
  "/api/checkout": { status: 409, body: { error: "out of stock", sku: "MUG-01" } },
};

const browserSteps = [
  { id: "open_shop", type: "goto", url: "https://shop.acme.dev/" },
  { id: "accept", type: "click", target: { role: "button", name: "Only necessary cookies" } },
  { id: "search", type: "fill", target: { label: "Search products" }, value: "coffee mug" },
  { id: "press_enter", type: "press", key: "Enter" },
  { id: "pick", type: "click", target: { role: "link", name: "Coffee mug, blue", fallbacks: [{ css: "a.product:first-child" }] } },
  { id: "size", type: "select", target: { label: "Size" }, value: "Large", by: "label" },
  { id: "terms", type: "setChecked", target: { label: "Gift wrap" }, checked: true },
  { id: "add", type: "click", target: { role: "button", name: "Add to cart" } },
  { id: "in_cart", type: "check", target: { testId: "cart-count" }, matcher: "toHaveText", expected: "1" },
];

export function browserFlowCollector(): Record<string, unknown> {
  return { id: "browser-flow-1", collectorId: "healthcheck-browser.flow", config: { version: 1, steps: browserSteps }, assertions: [{ id: "flow-passed", field: "passed", operator: "isTrue" }] };
}

function rule({ field, operator, value }: { field: string; operator: string; value: string | number }): Record<string, unknown> {
  return { field, operator, value };
}

function checkSpecs(): { name: string; strategyId: string; config: object; collectors: Record<string, unknown>[] }[] {
  return [
    {
      name: LIVE_CHECKS.http,
      strategyId: "healthcheck-http.http",
      config: { timeout: 10_000 },
      collectors: PATHS.map((path) => ({
        id: `get-${path.slice(1)}`,
        collectorId: "healthcheck-http.request",
        config: { url: `${FIXTURE_URL}${path}`, method: "GET", timeout: 5000 },
        assertions: [rule({ field: "statusCode", operator: "equals", value: 200 }), rule({ field: "responseTimeMs", operator: "lessThan", value: 800 })],
      })),
    },
    {
      name: LIVE_CHECKS.steps,
      strategyId: "healthcheck-http.http",
      config: { timeout: 10_000 },
      collectors: [
        {
          id: "order-flow",
          collectorId: "healthcheck-http.flow",
          config: {
            version: 1,
            timeout: 30_000,
            steps: [
              { type: "request", id: "log_in", name: "Log in", method: "POST", url: `${FIXTURE_URL}/api/login`, headers: [{ name: "content-type", value: "application/json" }], body: JSON.stringify({ user: "monitor" }), extract: [{ from: "jsonPath", expression: "$.token", variable: "token", sensitive: true }], assertions: [{ field: "statusCode", operator: "equals", value: 200 }] },
              { type: "request", id: "add_to_cart", name: "Add a mug to the cart", method: "POST", url: `${FIXTURE_URL}/api/cart`, headers: [{ name: "authorization", value: "Bearer ${{ steps.log_in.token }}" }, { name: "content-type", value: "application/json" }], body: JSON.stringify({ sku: "MUG-01" }), extract: [{ from: "jsonPath", expression: "$.cartId", variable: "cart_id" }], assertions: [{ field: "statusCode", operator: "equals", value: 201 }] },
              { type: "request", id: "check_out", name: "Check out", method: "POST", url: `${FIXTURE_URL}/api/checkout`, headers: [{ name: "authorization", value: "Bearer ${{ steps.log_in.token }}" }], assertions: [{ field: "statusCode", operator: "equals", value: 200 }] },
            ],
          },
        },
      ],
    },
    // Nothing listens on this port, so the connection is refused: a transport failure.
    { name: LIVE_CHECKS.down, strategyId: "healthcheck-tcp.tcp", config: { timeout: 3000, host: "db.acme.localhost", port: 3239 }, collectors: [] },
    { name: LIVE_CHECKS.browser, strategyId: "healthcheck-browser.browser", config: { timeout: 30_000, device: "desktop", stepTimeoutMs: 10_000, retryOnFailure: false, screenshots: "failure", blockTrackers: true, trustCheckstackCertificates: false }, collectors: [browserFlowCollector()] },
  ];
}

const sleep = (ms: number): Promise<void> => Bun.sleep(ms);

async function waitFor({ what, until, seconds = 40 }: { what: string; until: () => Promise<boolean>; seconds?: number }): Promise<void> {
  for (let i = 0; i < seconds; i++) {
    if (await until()) return;
    await sleep(1000);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

/** Create the live world once. Needs the backend and {@link startFixture}. */
export async function ensureLiveWorld({ client, databaseUrl }: { client: CheckstackClient; databaseUrl: string }): Promise<void> {
  const { systems } = await client.catalog.listSystems();
  if (systems.some((s) => s.name === LIVE_SYSTEM)) return;
  const pool = new pg.Pool({ connectionString: databaseUrl });
  let fixture: Fixture | undefined;
  try {
    fixture = startFixture({ answers: AT_OPEN });
    const system = await client.catalog.createSystem({ name: LIVE_SYSTEM, description: "Takes orders from the shop and hands them to payments and stock." });
    const groups = await client.catalog.listGroups();
    // Three groups, so the breadcrumb of the system has a "+N" menu.
    for (const name of ["Payments", "Platform", "Storefront", "Edge and delivery"]) {
      const group = groups.find((g) => g.name === name);
      if (group) await client.catalog.addSystemToGroup({ groupId: group.id, systemId: system.id });
    }
    const checks = new Map<string, string>();
    for (const spec of checkSpecs()) {
      const created = await client.healthcheck.createAndAssign({
        configuration: { name: spec.name, strategyId: spec.strategyId, config: spec.config, collectors: spec.collectors, intervalSeconds: 86_400 },
        systemId: system.id,
        enabled: spec.name !== LIVE_CHECKS.browser,
      } as never);
      checks.set(spec.name, created.id);
    }
    const apps = await client.auth.getApplications();
    const runAs = apps.find((a) => a.name === "Automation runner")?.id;
    if (!runAs) throw new Error("Seed application Automation runner is missing");
    const httpCheck = checks.get(LIVE_CHECKS.http);
    const runCheck = (id: string, name: string) => ({ id, enabled: true, continue_on_error: false, action: "healthcheck.run_now", config: { systemId: system.id, configurationId: checks.get(name) } });
    const post = { id: "tell_war_room", enabled: true, action: "integration-webhook.send", config: { url: "https://hooks.acme.invalid/war-room", method: "POST", body: "{\"text\":\"New incident\"}" } };
    const shared = { mode: "queued", concurrency_scope: "automation", max_runs: 10, conditions: [] };
    const onIncident = [{ id: "incident", event: "incident.incident_opened", config: { minSeverity: "minor" }, target: { systems: [system.id] } }];
    const automations = [
      { name: LIVE_AUTOMATIONS.recheck, group: "Reliability", description: "Runs the health check again, tells the war room and writes the incident to the system.", definition: { ...shared, triggers: onIncident, actions: [runCheck("run_check", LIVE_CHECKS.http), { ...post, continue_on_error: true }, { id: "tag_system", enabled: false, continue_on_error: false, action: "catalog.update_metadata", config: { systemId: system.id, strategy: "merge", metadata: { last_incident_id: "{{ trigger.payload.incidentId }}" } } }] } },
      { name: LIVE_AUTOMATIONS.stop, group: "Reliability", description: "Stops at the first step that fails.", definition: { ...shared, triggers: onIncident, actions: [{ ...post, continue_on_error: false }] } },
      { name: LIVE_AUTOMATIONS.rerun, group: "Reliability", description: "Runs every check of orders-api once.", definition: { ...shared, triggers: [{ id: "daily", event: "automation.cron", config: { expression: "0 6 * * *", timezone: "UTC" } }], actions: [runCheck("http", LIVE_CHECKS.http), runCheck("steps", LIVE_CHECKS.steps), runCheck("database", LIVE_CHECKS.down)] } },
    ];
    const ids = new Map<string, string>();
    for (const a of automations) {
      const created = await client.automation.createAutomation({ name: a.name, description: a.description, group: a.group, status: "enabled", runAs, definition: { name: a.name, ...a.definition } as never });
      ids.set(a.name, created.id);
    }
    const runsOf = async (id: string | undefined): Promise<number> => {
      const [row] = await queryRows<{ n: number }>({ pool, sql: `select count(*)::int as n from plugin_healthcheck.health_check_runs where configuration_id=$1`, params: [id] });
      return row?.n ?? 0;
    };
    const rerun = async (): Promise<void> => {
      const before = await runsOf(httpCheck);
      await client.automation.manualRun({ automationId: ids.get(LIVE_AUTOMATIONS.rerun) ?? "", payload: {} } as never);
      await waitFor({ what: "the check run", until: async () => (await runsOf(httpCheck)) > before });
      await sleep(1500);
    };
    // Enough failing runs to open the problem, then the changed answers.
    for (let i = 0; i < 4; i++) await rerun();
    fixture.set(FIXTURE_NOW);
    await rerun();
    // The real trigger: an incident on this system.
    await client.incident.createIncident({ title: "Orders cannot be paid", description: "Customers see an error at the payment step.", severity: "major", systemIds: [system.id], initialMessage: "We are looking into failed payments." });
    await waitFor({
      what: "the triggered automation runs",
      until: async () => {
        const { rows } = await pool.query(`select count(*)::int as n from plugin_automation.automation_runs where automation_id = any($1) and finished_at is not null`, [[ids.get(LIVE_AUTOMATIONS.recheck), ids.get(LIVE_AUTOMATIONS.stop)]]);
        return (rows[0].n as number) >= 2;
      },
    });
  } finally {
    fixture?.stop();
    await pool.end();
  }
}
