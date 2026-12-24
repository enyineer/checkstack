import type { APIRequestContext, Browser } from "@playwright/test";
import { Client } from "pg";
import { test, expect, type Page } from "@checkstack/test-utils-frontend/playwright";
import { e2eDatabaseUrl } from "./support/e2e-database";
import { seedPublishedStatusPage } from "./support/status-page-seed";

/**
 * What a visitor without an account learns from a public status page:
 *  - a missed SLO is an internal target: the working system stays "Operational",
 *    and the page does not say that there is an SLO,
 *  - a subscription is only confirmed when the server confirmed it, whatever the
 *    link in the mail or the connection does,
 *  - an error never shows a word the server said.
 *
 * Data-isolated: every entity is namespaced (`NS`).
 */
test.describe.configure({ mode: "serial" });

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SYSTEM = `Visitor Sys ${NS}`;
const TITLE = `Visitor Status ${NS}`;
const SLUG = `visitor-${NS}`;
const EMAIL = `visitor-${NS}@example.com`;
const NAV = 30_000;
const BACKEND_PORT = Number(process.env.CHECKSTACK_E2E_PORT ?? "3100");
/** A server text no visitor may ever read. */
const SECRET = "connect ECONNREFUSED 10.0.0.7:5432";

async function call<T>(request: APIRequestContext, path: string, json: unknown): Promise<T> {
  const response = await request.post(`/api/${path}`, { data: { json } });
  const text = await response.text();
  expect(response.ok(), `${path}: ${text}`).toBe(true);
  return (text ? (JSON.parse(text) as { json: T }).json : undefined) as T;
}

async function query<T>(sql: string, values: unknown[]): Promise<T[]> {
  const client = new Client({ connectionString: e2eDatabaseUrl() });
  await client.connect();
  try {
    const { rows } = await client.query(sql, values);
    return rows as T[];
  } finally {
    await client.end();
  }
}

async function visitor({ browser, baseURL }: { browser: Browser; baseURL: string }): Promise<Page> {
  const context = await browser.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  return context.newPage();
}

test.describe("a public status page as a visitor sees it", () => {
  test("a missed SLO does not change what a visitor sees of a working system", async ({ browser, request, baseURL }) => {
    const system = await call<{ id: string }>(request, "catalog/createSystem", { name: SYSTEM });
    await call(request, "healthcheck/createAndAssign", {
      configuration: {
        name: `Visitor tcp ${NS}`,
        strategyId: "healthcheck-tcp.tcp",
        config: { host: "127.0.0.1", port: BACKEND_PORT, timeout: 2000 },
        intervalSeconds: 10,
        collectors: [],
      },
      systemId: system.id,
      enabled: true,
    });
    const objective = await call<{ id: string }>(request, "slo/createObjective", {
      systemId: system.id,
      target: 99.9,
      windowDays: 7,
    });
    // Five hours of downtime two days ago: far more than 99.9 % allows.
    await query(
      `INSERT INTO plugin_slo.slo_downtime_events
         (id, objective_id, system_id, start_time, end_time, duration_seconds, attribution_type, source)
       VALUES ($1, $2, $3, now() - interval '48 hours', now() - interval '43 hours', 18000, 'self', 'healthcheck')`,
      [crypto.randomUUID(), objective.id, system.id],
    );
    // A write drops the cached status of the objective.
    await call(request, "slo/updateObjective", { id: objective.id, target: 99.95 });
    await expect
      .poll(async () => JSON.stringify(await call(request, "slo/getObjective", { id: objective.id })), {
        timeout: NAV,
      })
      .toContain('"isBreaching":true');

    const id = await seedPublishedStatusPage({
      request,
      title: TITLE,
      slug: SLUG,
      blocks: [
        {
          id: "health",
          type: "statuspage.systemHealth",
          config: { items: [{ systemId: system.id }], showUptime: true },
        },
      ],
    });
    await call(request, "statuspage/updateStatusPage", { id, emailSubscriptionsEnabled: true });

    // Signed in, the system does carry the missed SLO.
    await expect
      .poll(
        async () => {
          const { groups } = await call<{ groups: { issues: unknown[] }[] }>(
            request,
            "triage/getIssues",
            { systemIds: [system.id] },
          );
          return JSON.stringify(groups.flatMap(({ issues }) => issues));
        },
        { timeout: 90_000, intervals: [2000] },
      )
      .toMatch(/slo/i);
    // Its first check ran and passed: nothing is down right now.
    await expect
      .poll(
        async () =>
          JSON.stringify(await call(request, "statuspage/getPublishedStatusPage", { slug: SLUG })),
        { timeout: 90_000, intervals: [2000] },
      )
      .toContain('"status":"operational"');

    const page = await visitor({ browser, baseURL: String(baseURL) });
    await page.goto(`/statuspage/view/${SLUG}`, { waitUntil: "domcontentloaded" });
    // The overall line and the system's own row.
    await expect(page.getByText("All systems operational", { exact: true })).toBeVisible({
      timeout: NAV,
    });
    await expect(page.getByText("Operational", { exact: true })).toBeVisible();
    await expect(page.getByText(/outage|degraded/i)).toHaveCount(0);
    await expect(page.getByText(/SLO|breach|target|budget/i)).toHaveCount(0);
    await page.context().close();
  });

  test("only a link the server knows confirms a subscription", async ({ browser, baseURL }) => {
    const page = await visitor({ browser, baseURL: String(baseURL) });
    await page.goto(`/statuspage/view/${SLUG}`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Subscribe" }).click();
    await expect(page.getByLabel(/^Email/)).toHaveAttribute("aria-invalid", "true");
    await page.getByLabel(/^Email/).fill(EMAIL);
    await page.getByRole("button", { name: "Subscribe" }).click();
    await expect(page.getByText("Check your inbox")).toBeVisible({ timeout: NAV });

    const [row] = await query<{ verification_token: string; unsubscribe_token: string }>(
      "SELECT verification_token, unsubscribe_token FROM plugin_statuspage.status_page_subscribers WHERE email = $1",
      [EMAIL],
    );
    if (!row) throw new Error("no subscriber stored");

    await page.goto(`/statuspage/view/${SLUG}?verify=not-a-token`);
    await expect(page.getByText("This link is no longer valid.")).toBeVisible({ timeout: NAV });
    await expect(page.getByText("Your subscription is confirmed.")).toHaveCount(0);

    await page.goto(`/statuspage/view/${SLUG}?verify=${row.verification_token}`);
    await expect(page.getByText("Your subscription is confirmed.")).toBeVisible({ timeout: NAV });
    // The secret of the mail does not stay in the address.
    await expect(page).toHaveURL(new RegExp(`/statuspage/view/${SLUG}$`));

    await page.goto(`/statuspage/view/${SLUG}?unsubscribe=${row.unsubscribe_token}`);
    await expect(page.getByText("You are unsubscribed.")).toBeVisible({ timeout: NAV });
    await page.goto(`/statuspage/view/${SLUG}?unsubscribe=${row.unsubscribe_token}`);
    await expect(page.getByText("This link is no longer valid.")).toBeVisible({ timeout: NAV });
    await page.context().close();
  });

  test("a server that fails is said plainly, without its words", async ({ browser, baseURL }) => {
    const page = await visitor({ browser, baseURL: String(baseURL) });
    const fail = (procedure: string) =>
      page.route(`**/api/**/${procedure}`, (route) =>
        route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            json: { defined: false, code: "INTERNAL_SERVER_ERROR", status: 500, message: SECRET },
          }),
        }),
      );

    await fail("verifyStatusPageSubscription");
    await page.goto(`/statuspage/view/${SLUG}?verify=some-token`);
    await expect(page.getByText("Your subscription is not confirmed yet.")).toBeVisible({ timeout: NAV });
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();

    await fail("subscribeToStatusPage");
    await page.getByLabel(/^Email/).fill(`other-${EMAIL}`);
    await page.getByRole("button", { name: "Subscribe" }).click();
    await expect(page.getByText("You are not subscribed yet.")).toBeVisible({ timeout: NAV });
    await expect(page.getByText("ECONNREFUSED")).toHaveCount(0);

    await fail("getPublishedStatusPage");
    await page.goto(`/statuspage/view/${SLUG}`);
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("ECONNREFUSED")).toHaveCount(0);
    await expect(page.getByText(/operational/i)).toHaveCount(0);
    await page.context().close();
  });
});
