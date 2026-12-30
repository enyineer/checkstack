import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext, Page } from "@playwright/test";

/**
 * A policy set to "Critical only": a warning problem opens no on-call alert,
 * the problem page and the system page say why, and the alert opens when the
 * problem gets worse.
 *
 * Data isolation: everything is seeded under a unique suffix.
 */
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const NAV = 30_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SHOTS = process.env.SHOTS_DIR;
const SKIP_TEXT =
  "On-call is not alerted: this policy only alerts for critical problems.";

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

/** The page at desktop and at 360 px, when screenshots are asked for. */
async function shoot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}-1440.png`, fullPage: true, animations: "disabled" });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.screenshot({ path: `${SHOTS}/${name}-360.png`, fullPage: true, animations: "disabled" });
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("a warning problem opens no alert under Critical only, until it gets worse", async ({
  page,
  request,
  baseURL,
}) => {
  test.setTimeout(240_000);
  const me = await orpc<{ id: string }>(
    request,
    "auth",
    "getCurrentUserProfile",
  );
  const { id: systemId } = await orpc<{ id: string }>(
    request,
    "catalog",
    "createSystem",
    { name: `Filter ${NS}` },
  );
  const { id: scheduleId } = await orpc<{ id: string }>(
    request,
    "oncall",
    "createSchedule",
    {
      name: `Filter rota ${NS}`,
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
  const { id: policyId } = await orpc<{ id: string }>(
    request,
    "oncall",
    "createPolicy",
    {
      name: `Filter policy ${NS}`,
      levels: [
        {
          timeoutMinutes: 30,
          targets: [{ kind: "schedule", id: scheduleId }],
          callFlowId: null,
        },
      ],
    },
  );

  // Set "Critical only" in the editor.
  await page.goto(`/oncall/policies/${policyId}`);
  const severity = page.getByLabel("Minimum severity");
  await expect(severity).toBeVisible({ timeout: NAV });
  await severity.click();
  await page.getByRole("option", { name: "Critical only" }).click();
  await page.getByRole("button", { name: "Only some" }).or(
    page.getByRole("radio", { name: "Only some" }),
  ).click();
  await expect(page.getByLabel("Health check failing")).toBeVisible({
    timeout: NAV,
  });
  await page.getByLabel("Health check failing").check();
  await shoot(page, "policy-editor");
  await page.getByRole("radio", { name: "All kinds" }).or(
    page.getByRole("button", { name: "All kinds" }),
  ).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect
    .poll(async () =>
      orpc<{ minSeverity: string; problemKindIds: string[] | null }>(
        request,
        "oncall",
        "getPolicy",
        { id: policyId },
      ),
    )
    .toMatchObject({ minSeverity: "error", problemKindIds: null });
  await page.goto("/oncall/policies");
  await expect(page.getByText("Critical problems only").first()).toBeVisible({
    timeout: NAV,
  });
  await shoot(page, "policy-list");

  await orpc(request, "oncall", "setSystemAttachment", {
    systemId,
    scheduleId,
    policyId,
  });

  // A failed assertion of degraded severity: a warning problem.
  const collector = (ruleSeverity: "degraded" | "unhealthy") => ({
    id: "status",
    collectorId: "healthcheck-http.request",
    config: { url: `${baseURL}/.checkstack/ready` },
    assertions: [
      {
        field: "statusCode",
        operator: "equals",
        value: 599,
        severity: ruleSeverity,
      },
    ],
  });
  const created = await orpc<{ id?: string; configuration?: { id: string } }>(
    request,
    "healthcheck",
    "createAndAssign",
    {
      configuration: {
        name: `Filter check ${NS}`,
        strategyId: "healthcheck-http.http",
        config: { timeout: 5000 },
        intervalSeconds: 10,
        collectors: [collector("degraded")],
      },
      systemId,
      enabled: true,
      stateThresholds: {
        mode: "consecutive",
        healthy: { minSuccessCount: 1 },
        degraded: { minFailureCount: 1 },
        unhealthy: { minFailureCount: 1 },
      },
    },
  );
  const configurationId = created.configuration?.id ?? created.id ?? "";

  const problem = async () => {
    const found = await orpc<{
      problems: Array<{ id: string; severity: string; responderUserId: string | null }>;
    }>(request, "problems", "listProblems", { systemIds: [systemId] });
    return found.problems[0];
  };
  const severityNow = async () => {
    const found = await problem();
    return found?.severity;
  };
  const responderNow = async () => {
    const found = await problem();
    return found?.responderUserId;
  };
  await expect
    .poll(severityNow, {
      timeout: 90_000,
      intervals: [2000],
    })
    .toBe("warning");
  // The person on call is its responder, so paging has seen the problem.
  await expect
    .poll(responderNow, {
      timeout: 60_000,
      intervals: [2000],
    })
    .toBe(me.id);
  const alerts = () =>
    orpc<unknown[]>(request, "oncall", "listPages", {
      filter: "all",
      systemId,
    });
  expect(await alerts()).toEqual([]);

  const { id: problemId } = (await problem()) ?? { id: "" };
  await page.goto(`/problems/${problemId}`);
  await expect(page.getByText(SKIP_TEXT)).toBeVisible({ timeout: NAV });
  await shoot(page, "problem-page");
  await page.goto(`/systems/${systemId}`);
  await expect(
    page.getByText("This policy only alerts for critical problems.").first(),
  ).toBeVisible({ timeout: NAV });
  await shoot(page, "system-page");

  // It gets worse: the alert opens now.
  await orpc(request, "healthcheck", "updateConfiguration", {
    id: configurationId,
    body: { collectors: [collector("unhealthy")] },
  });
  await expect
    .poll(async () => {
      const open = await alerts();
      return open.length;
    }, {
      timeout: 120_000,
      intervals: [2000],
    })
    .toBe(1);
});
