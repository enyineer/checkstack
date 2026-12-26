import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext, Page } from "@playwright/test";

/**
 * The on-call leftovers end to end, with screenshots at 1440x900 and 375x812:
 * the "Alert the people on call" dialog, an escalated page, a failed delivery in the
 * timeline, an expired page, the responder control on a problem and the alert
 * service key picker on an attachment.
 *
 * A failing TCP check opens a problem on a system whose policy has two levels
 * that wait one minute each, so the page really escalates and expires. The
 * failed phone-call delivery is written straight into the page timeline (no
 * delivery provider that fails exists in the e2e lane). The service key part
 * needs a GoAlert (`CHECKSTACK_E2E_GOALERT_URL`) and is skipped without one.
 * Data-isolated: everything is namespaced.
 */
test.describe.configure({ mode: "serial" });

const NAV = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SHOTS = process.env.SHOTS_DIR;
const SIZES = [
  { name: "1440", width: 1440, height: 900 },
  { name: "375", width: 375, height: 812 },
] as const;
const GOALERT_URL = process.env.CHECKSTACK_E2E_GOALERT_URL;
const GOALERT_ADMIN = process.env.CHECKSTACK_E2E_GOALERT_ADMIN ?? "admin";
const GOALERT_ADMIN_PASSWORD =
  process.env.CHECKSTACK_E2E_GOALERT_ADMIN_PASSWORD ?? "it-goalert-admin-pass";

async function orpc<T = Record<string, unknown>>(
  request: APIRequestContext,
  plugin: string,
  proc: string,
  input: unknown = {},
): Promise<T> {
  const res = await request.post(`/api/${plugin}/${proc}`, {
    data: { json: input },
  });
  const text = await res.text();
  expect(
    res.ok(),
    `${plugin}.${proc} failed: HTTP ${res.status()} ${text}`,
  ).toBeTruthy();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return (body.json ?? body) as T;
}

/** Screenshot the current page at both viewports, restoring the first. */
async function shoot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/${name}-${size.name}.png` });
  }
  await page.setViewportSize({
    width: SIZES[0].width,
    height: SIZES[0].height,
  });
}

function e2eDatabaseUrl(): string {
  let base = process.env.DATABASE_URL;
  if (!base) {
    let dir = process.cwd();
    for (let depth = 0; depth < 6 && !base; depth += 1) {
      const candidate = path.join(dir, ".env");
      if (existsSync(candidate)) {
        const line = readFileSync(candidate, "utf8")
          .split("\n")
          .find((l) => l.trim().startsWith("DATABASE_URL="));
        base = line
          ?.trim()
          .slice("DATABASE_URL=".length)
          .replaceAll(/^["']|["']$/g, "");
        break;
      }
      dir = path.dirname(dir);
    }
  }
  if (!base) throw new Error("No DATABASE_URL for the e2e database");
  const url = new URL(base);
  url.pathname = `/${process.env.CHECKSTACK_E2E_DB_NAME ?? "checkstack_e2e"}`;
  return url.toString();
}

let systemId = "";
let pageId = "";
let problemId = "";
let userId = "";

test("a failing check opens a problem and a page; the responder control and the question before people are alerted", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const me = await orpc<{ id: string }>(
    request,
    "auth",
    "getCurrentUserProfile",
  );
  userId = me.id;
  const system = await orpc<{ id: string }>(
    request,
    "catalog",
    "createSystem",
    { name: `Final ${NS}` },
  );
  systemId = system.id;
  const makeSchedule = (name: string) =>
    orpc<{ id: string }>(request, "oncall", "createSchedule", {
      name,
      timeZone: "UTC",
      layers: [
        {
          name: "Primary",
          startDate: "2026-01-05",
          handoffTime: "09:00",
          rotationLength: 1,
          rotationUnit: "weeks",
          simultaneous: true,
          participants: [me.id],
          restrictions: [],
        },
      ],
    });
  const first = await makeSchedule(`Final primary ${NS}`);
  const second = await makeSchedule(`Final secondary ${NS}`);
  const policy = await orpc<{ id: string; warnings: unknown[] }>(
    request,
    "oncall",
    "createPolicy",
    {
      name: `Final policy ${NS}`,
      repeatCount: 0,
      levels: [
        {
          timeoutMinutes: 1,
          targets: [{ kind: "schedule", id: first.id }],
          callFlowId: null,
        },
        {
          timeoutMinutes: 1,
          targets: [{ kind: "schedule", id: second.id }],
          callFlowId: null,
        },
      ],
    },
  );
  expect(Array.isArray(policy.warnings)).toBe(true);
  await orpc(request, "oncall", "setSystemAttachment", {
    systemId,
    scheduleId: first.id,
    policyId: policy.id,
  });

  await orpc(request, "healthcheck", "createAndAssign", {
    configuration: {
      name: `Final check ${NS}`,
      strategyId: "healthcheck-tcp.tcp",
      config: { host: "127.0.0.1", port: 1, timeout: 1000 },
      intervalSeconds: 10,
      collectors: [],
    },
    systemId,
    enabled: true,
    stateThresholds: {
      mode: "consecutive",
      healthy: { minSuccessCount: 1 },
      degraded: { minFailureCount: 1 },
      unhealthy: { minFailureCount: 1 },
    },
  });
  await expect
    .poll(
      async () => {
        const pages = await orpc<
          Array<{ id: string; problemId: string | null }>
        >(request, "oncall", "listPages", { filter: "active", systemId });
        const [open] = pages;
        if (open) {
          pageId = open.id;
          problemId = open.problemId ?? "";
        }
        return pages.length;
      },
      { timeout: 120_000, intervals: [2000] },
    )
    .toBeGreaterThan(0);
  expect(problemId).not.toBe("");

  // The responder control on the problem (the on-call person was assigned).
  await page.goto(`/problems/${problemId}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("problem-responder")).toBeVisible({
    timeout: NAV,
  });
  await expect(
    page
      .getByRole("button", { name: "Change" })
      .or(page.getByRole("button", { name: "Acknowledge" }))
      .first(),
  ).toBeVisible({ timeout: NAV });
  await shoot(page, "responder-control");

  // Alert the people on call: the contributed actions sit behind "More".
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: "Alert the people on call" }).first().click();
  await expect(
    page.getByRole("heading", { name: /^Alert .+ for .+\?$/ }),
  ).toBeVisible({ timeout: NAV });
  await shoot(page, "page-on-call-dialog");
  await page.keyboard.press("Escape");
});

test("an escalated page and a failed delivery in the timeline", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  await expect
    .poll(
      async () => {
        const detail = await orpc<{ page: { currentLevel: number } }>(
          request,
          "oncall",
          "getPage",
          { pageId },
        );
        return detail.page.currentLevel;
      },
      {
        timeout: 150_000,
        intervals: [3000],
      },
    )
    .toBeGreaterThanOrEqual(1);

  // A phone call that failed, on the first level's notification.
  const client = new Client({ connectionString: e2eDatabaseUrl() });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO plugin_oncall.page_events (id, page_id, at, type, level, cycle, user_id, channel, detail)
       VALUES ($1, $2, now() - interval '50 seconds', 'delivery_failed', 0, 0, $3, 'Phone call', 'The provider rejected the number')`,
      [crypto.randomUUID(), pageId, userId],
    );
  } finally {
    await client.end();
  }
  await page.goto(`/oncall/pages/${pageId}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText(/Escalated|escalated/).first()).toBeVisible({
    timeout: NAV,
  });
  await shoot(page, "escalated-page");
  await expect(page.getByText(/Phone call failed/).first()).toBeVisible({
    timeout: NAV,
  });
  await page
    .getByText(/Phone call failed/)
    .first()
    .scrollIntoViewIfNeeded();
  await shoot(page, "failed-delivery-timeline");
});

test("an expired page", async ({ page, request }) => {
  test.setTimeout(240_000);
  await expect
    .poll(
      async () => {
        const detail = await orpc<{ page: { status: string } }>(
          request,
          "oncall",
          "getPage",
          { pageId },
        );
        return detail.page.status;
      },
      {
        timeout: 150_000,
        intervals: [3000],
      },
    )
    .toBe("expired");
  await page.goto(`/oncall/pages/${pageId}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText(/Nobody answered/).first()).toBeVisible({ timeout: NAV });
  await shoot(page, "expired-page");
});

test.describe("the alert service key", () => {
  test.skip(
    !GOALERT_URL,
    "needs CHECKSTACK_E2E_GOALERT_URL (a GoAlert from docker-compose-it.yml)",
  );

  test("the attach editor of a mirrored schedule offers only secrets the caller may use", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const secretName = `goalert-key-${NS}`;
    await orpc(request, "secrets", "createSecret", {
      name: secretName,
      value: `svc-${NS}`,
    });
    // A GoAlert schedule to mirror, created through its own API.
    const login = await fetch(
      `${GOALERT_URL}/api/v2/identity/providers/basic`,
      {
        method: "POST",
        redirect: "manual",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          referer: `${GOALERT_URL}/`,
        },
        body: new URLSearchParams({
          username: GOALERT_ADMIN,
          password: GOALERT_ADMIN_PASSWORD,
        }).toString(),
      },
    );
    const cookie = login.headers
      .getSetCookie()
      .find((c) => c.startsWith("goalert_session.2="));
    if (!cookie) throw new Error("GoAlert admin login failed");
    const token =
      cookie.split(";")[0]?.slice("goalert_session.2=".length) ?? "";
    const created = await fetch(`${GOALERT_URL}/api/graphql`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        query: `mutation($i:CreateScheduleInput!){ createSchedule(input:$i){ id } }`,
        variables: { i: { name: `E2E final ${NS}`, timeZone: "UTC" } },
      }),
    });
    const body = (await created.json()) as {
      data?: { createSchedule: { id: string } };
      errors?: Array<{ message: string }>;
    };
    if (!body.data) throw new Error(`GoAlert: ${body.errors?.[0]?.message}`);
    const connection = await orpc<{ id: string }>(
      request,
      "integration",
      "createConnection",
      {
        providerId: "oncall-goalert.goalert",
        name: `GoAlert final ${NS}`,
        config: {
          baseUrl: GOALERT_URL,
          authMode: "password",
          username: GOALERT_ADMIN,
          password: GOALERT_ADMIN_PASSWORD,
        },
      },
    );
    const schedule = await orpc<{ id: string }>(
      request,
      "oncall",
      "createSchedule",
      {
        name: `Mirror final ${NS}`,
        timeZone: "UTC",
        providerId: "oncall-goalert.goalert",
        providerConfigRef: connection.id,
        externalScheduleId: body.data.createSchedule.id,
        layers: [],
      },
    );
    await page.goto(`/oncall/schedules/${schedule.id}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: "Attached to", level: 2 }),
    ).toBeVisible({ timeout: NAV });
    const picker = page.getByRole("combobox", { name: "Alert service key" });
    await picker.scrollIntoViewIfNeeded();
    await expect(picker).toBeVisible({ timeout: NAV });
    await picker.click();
    await expect(page.getByRole("option", { name: secretName })).toBeVisible({
      timeout: NAV,
    });
    await shoot(page, "attachment-secret-field");
    await page.keyboard.press("Escape");

    // The save refuses a secret the caller may not use, even sent by hand: a
    // service key that does not exist is a 400.
    const refused = await request.post(`/api/oncall/setSystemAttachment`, {
      data: {
        json: {
          systemId,
          scheduleId: schedule.id,
          policyId: null,
          externalServiceSecret: `missing-${NS}`,
        },
      },
    });
    expect(refused.status()).toBe(400);
  });
});
