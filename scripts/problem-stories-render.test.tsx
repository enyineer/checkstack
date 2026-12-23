import "../core/test-utils-frontend/src/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { resolveStoredText } from "../core/common/src/index";
import { hostPluginRegistry } from "../core/frontend-api/src/host";
import {
  assertNoDefinitionIdLeak,
  mockApi,
  renderPlugin,
  waitFor,
} from "../core/test-utils-frontend/src/index";
import {
  ProblemsApi,
  normalizeStory,
  problemsRoutes,
  type ProblemDetail,
  type ProblemStoryInput,
} from "../core/problems-common/src/index";
import problemsPlugin from "../core/problems-frontend/src/index";
import { buildQueueLagStory } from "../core/queue-backend/src/problems";
import { telemetrySourceProblemStory } from "../core/telemetry-backend/src/problem-story";
import { buildGitopsSyncStory } from "../core/gitops-backend/src/problems";
import { traceSpikeProblemStory } from "../core/tracestream-backend/src/problem-story";
import { anomalyProblemStory } from "../core/anomaly-backend/src/problem-story";
import { logSpikeProblemStory } from "../core/logstream-backend/src/problem-story";
import { buildSatelliteStory } from "../core/satellite-backend/src/problems";
import { scrapeProblemStory } from "../core/metricstream-backend/src/problem-story";
import { buildAutomationProblemStory, buildRunFailingStory } from "../core/automation-backend/src/problems";
import { buildVulnerabilityStory } from "../core/script-packages-backend/src/problems";
import { sloBreachProblemStory } from "../core/slo-backend/src/problem-story";
import { buildWebhookDeliveryStory } from "../plugins/integration-webhook-backend/src/delivery-health";
import { buildHealthProblemStory } from "../core/healthcheck-backend/src/problem-story";

/**
 * Every in-tree problem kind's representative story renders on the problem
 * page without showing a plugin-defined id as text (DESIGN.md R6), and its
 * headline reaches the page. One parametrized test over every kind's real
 * story builder, so a kind that leaks an id, or a builder whose output the page
 * cannot render, fails here.
 */

const at = new Date("2026-06-01T04:38:00Z");

const healthRun = {
  status: "unhealthy",
  message: "Check failed",
  metadata: {
    collectors: {
      "entry-a": {
        statusCode: 404,
        _collectorId: "healthcheck-http.request",
        _assertions: [
          {
            key: "statusCode|equals|200",
            field: "statusCode",
            operator: "equals",
            value: "200",
            valueType: "number",
            passed: false,
            state: "fail",
            actual: "404",
            ruleId: "status",
          },
        ],
        _verdict: { verdict: "unhealthy", decidedBy: ["status"], groups: [] },
      },
    },
  },
};

const stories: Array<{ kind: string; story: ProblemStoryInput }> = [
  {
    kind: "health check",
    story: buildHealthProblemStory({
      checkName: "Checkout API",
      configurationId: "cfg-1",
      systemId: "sys-1",
      runId: "run-1",
      run: healthRun,
      collectors: [
        {
          entryId: "entry-a",
          label: "HTTP request",
          instanceLabel: "GET https://shop.example/api/health",
          collectorId: "healthcheck-http.request",
          instanceNoun: { singular: "request", plural: "requests" },
          order: 0,
          contract: {
            assertable: [
              { field: "statusCode", label: "Status code", symptom: "returned an unexpected status code", kind: "number" },
            ],
            defaults: [],
          },
        },
      ],
    }),
  },
  {
    kind: "queue lag",
    story: buildQueueLagStory({
      pending: 640,
      thresholds: { warningThreshold: 100, criticalThreshold: 500 },
      severity: "critical",
    }),
  },
  {
    kind: "telemetry source",
    story: telemetrySourceProblemStory({
      sourceId: "src-1",
      sourceName: "prod-prometheus",
      sourceTypeName: "Prometheus scrape",
      failing: true,
      consecutiveFailures: 4,
      lastError: "connection refused",
    }),
  },
  {
    kind: "gitops sync",
    story: buildGitopsSyncStory({
      provider: { id: "prov-1", type: "github", target: "acme/ops", syncInterval: 60, typeLabel: "GitHub" },
      error: "Manifest invalid: system.yaml",
    }),
  },
  {
    kind: "trace spike",
    story: traceSpikeProblemStory({
      streamId: "stream-1",
      streamName: "Checkout traces",
      errorSpanCount: 120,
      threshold: 50,
      trailingAvgPerMinute: 12,
      systemIds: ["sys-1"],
    }),
  },
  {
    kind: "anomaly",
    story: anomalyProblemStory({
      anomalyKind: "spike",
      systemId: "sys-1",
      systemName: "Checkout",
      fieldPath: "responseTimeMs",
      observedValue: 950,
      baselineMean: 210,
      projectedChange: null,
      outcome: "bad",
    }),
  },
  {
    kind: "log spike",
    story: logSpikeProblemStory({
      streamId: "stream-2",
      streamName: "Checkout logs",
      errorFatalCount: 300,
      threshold: 100,
      trailingAvgPerMinute: 20,
      linkedSystemIds: ["sys-1"],
    }),
  },
  {
    kind: "satellite offline",
    story: buildSatelliteStory({
      satelliteId: "sat-1",
      name: "office-berlin",
      region: "eu-central",
      lastHeartbeatAt: new Date(at.getTime() - 10 * 60_000),
      condition: "bad",
      observedAt: at,
    }),
  },
  {
    kind: "metric scrape",
    story: scrapeProblemStory({
      streamId: "stream-3",
      streamName: "Centrifugo metrics",
      sourceId: "src-1",
      sourceName: "prod-prometheus",
      failing: true,
      consecutiveFailures: 5,
      lastError: "HTTP 503",
      systemIds: ["sys-1"],
    }),
  },
  {
    kind: "automation run failing",
    story: buildRunFailingStory({
      automationId: "auto-1",
      automationName: "Page on-call for checkout",
      runId: "run-9",
      error: "HTTP 500: boom",
      failure: null,
    }),
  },
  {
    kind: "automation problem",
    story: buildAutomationProblemStory({
      automationId: "auto-1",
      automationName: "Disk watch",
      runId: "run-2",
      title: "Disk almost full",
      facts: { disk: "/var", free: 3 },
      condition: "bad",
    }),
  },
  {
    kind: "script package vulnerability",
    story: buildVulnerabilityStory({
      advisory: {
        packageName: "lodash",
        advisoryId: "1234",
        title: "Prototype pollution",
        severity: "high",
        vulnerableVersions: "<4.17.21",
        url: null,
        cvssScore: 7.4,
      },
      installedVersion: "4.17.10",
      condition: "bad",
    }),
  },
  {
    kind: "SLO missed",
    story: sloBreachProblemStory({
      objective: { id: "obj-1", systemId: "sys-1", target: 99.9, windowDays: 30 },
      systemName: "Checkout",
      budgetRemainingPercent: -12,
      availability: 99.5,
    }),
  },
  {
    kind: "webhook delivery",
    story: buildWebhookDeliveryStory({
      endpoint: "https://hooks.example/notify",
      failing: true,
      consecutiveFailures: 6,
      lastStatus: 500,
      lastError: null,
      automationId: "auto-1",
      runId: "run-3",
    }),
  },
];

function detailOf({ story }: { story: ProblemDetail["story"] }): ProblemDetail {
  return {
    id: "p-1",
    kindId: "demo.kind",
    kindLabel: "Demo kind",
    icon: "Activity",
    title: "A problem",
    summary: null,
    severity: "warning",
    state: "open",
    systemId: null,
    environmentId: null,
    openedAt: at,
    lastBadAt: at,
    recoveringSince: null,
    closeAt: null,
    closedAt: null,
    flapCount: 0,
    flapStartedAt: null,
    occurrence: 1,
    responderUserId: null,
    responderName: null,
    href: "/problems/p-1",
    key: {},
    evidenceAtOpen: {},
    evidenceAtClose: null,
    evidenceLatest: {},
    story,
    storyAtOpen: story,
    hasStory: true,
    recoveryMs: 300_000,
    flapLookbackMs: 3_600_000,
    stableMs: 2_700_000,
    mutedBy: null,
    events: [{ seq: 1, at, type: "opened", severity: "warning", note: null }],
    previousOccurrences: [],
    links: [],
    eventsTruncated: false,
  };
}

afterEach(() => hostPluginRegistry.reset());

describe("every problem kind's story renders without leaking a definition id", () => {
  it("covers all thirteen in-tree kinds", () => {
    expect(stories.length).toBeGreaterThanOrEqual(13);
  });

  // A problem must lead somewhere: every kind names ONE primary step (the
  // button of the action bar: "Open check", "Open run") so nobody has to hunt.
  for (const { kind, story } of stories) {
    it(`${kind}: names exactly one primary next step`, () => {
      const primaries = normalizeStory({ story }).links.filter((link) => link.role === "primary");
      expect(primaries).toHaveLength(1);
    });
  }

  for (const { kind, story } of stories) {
    it(`${kind}: the story is valid and renders its headline, with no plugin-defined id as text`, async () => {
      const normalized = normalizeStory({ story });
      const view = await renderPlugin({
        plugin: problemsPlugin,
        route: problemsRoutes.routes.detail,
        routeParams: { problemId: "p-1" },
        apis: [mockApi(ProblemsApi, { getProblem: async () => detailOf({ story: normalized }) })],
      });
      const headline = resolveStoredText(normalized.headline);
      await waitFor(() => expect(view.getByTestId("problem-headline").textContent).toContain(headline));
      assertNoDefinitionIdLeak({ container: view.container, label: `${kind} story` });
    });
  }
});
