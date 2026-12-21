import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext } from "@playwright/test";

/**
 * Paging end to end: a failing health check on a system that has an on-call
 * schedule and an escalation policy opens a page, the page shows in the Pages
 * list and its detail with a timeline, and acknowledging it stops escalation.
 *
 * Data isolation: everything is seeded under a unique suffix and only its own
 * rows are asserted on.
 */
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const NAV = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SHOTS = process.env.SHOTS_DIR;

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

let systemId = "";
let systemName = "";

test("a failing check on a system with on-call opens a page that shows in Pages", async ({
  page,
  request,
}) => {
  const me = await orpc<{ id: string }>(
    request,
    "auth",
    "getCurrentUserProfile",
  );
  systemName = `Paging ${NS}`;
  const system = await orpc<{ id: string }>(
    request,
    "catalog",
    "createSystem",
    { name: systemName },
  );
  systemId = system.id;
  const schedule = await orpc<{ id: string }>(
    request,
    "oncall",
    "createSchedule",
    {
      name: `Paging rota ${NS}`,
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
    },
  );
  const policy = await orpc<{ id: string }>(request, "oncall", "createPolicy", {
    name: `Paging policy ${NS}`,
    repeatCount: 0,
    levels: [
      {
        timeoutMinutes: 30,
        targets: [{ kind: "schedule", id: schedule.id }],
        callFlowId: null,
      },
    ],
  });
  await orpc(request, "oncall", "setSystemAttachment", {
    systemId,
    scheduleId: schedule.id,
    policyId: policy.id,
  });

  // A TCP check against a closed port fails every run: a problem opens.
  await orpc(request, "healthcheck", "createAndAssign", {
    configuration: {
      name: `Paging check ${NS}`,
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
        const pages = await orpc<Array<{ systemId: string; status: string }>>(
          request,
          "oncall",
          "listPages",
          { filter: "active", systemId },
        );
        return pages.length;
      },
      { timeout: 120_000, intervals: [2000] },
    )
    .toBeGreaterThan(0);

  await page.goto("/oncall/pages");
  await expect(
    page.getByRole("heading", { name: "On-call pages" }).first(),
  ).toBeVisible({ timeout: NAV });
  await expect(page.getByText(systemName).first()).toBeVisible({
    timeout: NAV,
  });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pages-list-1440.png` });

  await page.getByText(systemName).first().click();
  await expect(
    page.getByText(/Waiting for acknowledgement|Open/i).first(),
  ).toBeVisible({ timeout: NAV });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/page-detail-1440.png` });
});

test("acknowledging the page stops the escalation", async ({
  page,
  request,
}) => {
  const [open] = await orpc<Array<{ id: string }>>(
    request,
    "oncall",
    "listPages",
    { filter: "active", systemId },
  );
  expect(open).toBeDefined();
  await page.goto(`/oncall/pages/${open!.id}`);
  await page
    .getByRole("button", { name: /^Acknowledge/ })
    .first()
    .click();
  await expect(page.getByText(/Acknowledged/).first()).toBeVisible({
    timeout: NAV,
  });
  const detail = await orpc<{
    page: {
      status: string;
      nextEscalationAt: string | null;
      acknowledgedVia: string | null;
      problemId: string | null;
    };
    events: Array<{ type: string }>;
  }>(request, "oncall", "getPage", { pageId: open!.id });
  expect(detail.page.status).toBe("acknowledged");
  expect(detail.page.nextEscalationAt).toBeNull();
  expect(detail.page.acknowledgedVia).toBe("ui");
  // The problem's responder is the person who acknowledged.
  expect(detail.events.map((e) => e.type)).toContain("responder_assigned");
  const problem = await orpc<{ responderUserId: string | null }>(
    request,
    "problems",
    "getProblem",
    { id: detail.page.problemId },
  );
  expect(problem.responderUserId).not.toBeNull();
  if (SHOTS)
    await page.screenshot({
      path: `${SHOTS}/page-detail-acknowledged-1440.png`,
    });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("the Pages list and a page detail fit the screen", async ({
    page,
    request,
  }) => {
    // Self-contained: its own system, schedule and policy, then a manual page.
    const me = await orpc<{ id: string }>(
      request,
      "auth",
      "getCurrentUserProfile",
    );
    const own = await orpc<{ id: string }>(request, "catalog", "createSystem", {
      name: `Phone paging ${NS}`,
    });
    const schedule = await orpc<{ id: string }>(
      request,
      "oncall",
      "createSchedule",
      {
        name: `Phone rota ${NS}`,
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
      },
    );
    await orpc(request, "oncall", "setSystemAttachment", {
      systemId: own.id,
      scheduleId: schedule.id,
      policyId: null,
    });
    const made = await orpc<{ pageId: string }>(
      request,
      "oncall",
      "pageSystem",
      {
        systemId: own.id,
        message: `Manual page ${NS}`,
      },
    );
    await page.goto("/oncall/pages");
    await expect(
      page.getByText(`Manual page ${NS}`).filter({ visible: true }).first(),
    ).toBeVisible({ timeout: NAV });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/pages-list-375.png` });
    await page.goto(`/oncall/pages/${made.pageId}`);
    // The title also sits in a hidden (collapsed) duplicate on a phone: wait for a visible one.
    await expect(
      page.getByText(`Manual page ${NS}`).filter({ visible: true }).first(),
    ).toBeVisible({ timeout: NAV });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow).toBe(false);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/page-detail-375.png` });
  });
});
