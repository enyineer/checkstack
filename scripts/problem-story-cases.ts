import type { ProblemStoryInput } from "../core/problems-common/src/index";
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
import { buildDefinitionAttentionStory } from "../core/automation-backend/src/definition-attention";
import { buildHealthProblemStory } from "../core/healthcheck-backend/src/problem-story";
import { buildPhoneProviderStory } from "../core/voice-backend/src/problems";

/**
 * One case per problem kind: its real story builder with the input of the
 * moment the problem opened, of a later moment that is worse, and of the end.
 * Used by the story guards; `problem-stories.test.ts` fails when a builder of
 * the monorepo has no case here.
 */
export interface ProblemStoryCase {
  kind: string;
  /** The exported function that builds the story. */
  builder: string;
  open: ProblemStoryInput;
  /** The same trouble, worse. Absent for a kind whose values cannot get worse. */
  worse?: ProblemStoryInput;
  /** The story of the end. Absent for a kind that keeps its last story when it closes. */
  ended?: ProblemStoryInput;
}

const at = new Date("2026-06-01T04:38:00Z");

function healthRun({ latencyMs }: { latencyMs: number }) {
  return {
    status: "unhealthy",
    message: "Check failed",
    metadata: {
      collectors: {
        "entry-a": {
          statusCode: 404,
          responseTimeMs: latencyMs,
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
            {
              key: "responseTimeMs|lessThan|500",
              field: "responseTimeMs",
              operator: "lessThan",
              value: "500",
              valueType: "number",
              passed: false,
              state: "fail",
              actual: String(latencyMs),
              ruleId: "latency",
            },
          ],
          _verdict: { verdict: "unhealthy", decidedBy: ["status", "latency"], groups: [] },
        },
      },
    },
  };
}

const health = ({ latencyMs }: { latencyMs: number }) =>
  buildHealthProblemStory({
    checkName: "Checkout API",
    configurationId: "cfg-1",
    systemId: "sys-1",
    runId: "run-1",
    run: healthRun({ latencyMs }),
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
            {
              field: "statusCode",
              label: "Status code",
              symptom: "returned an unexpected status code",
              kind: "number",
            },
            {
              field: "responseTimeMs",
              label: "Response time",
              symptom: "answered too slowly",
              kind: "duration",
              unit: "ms",
            },
          ],
          defaults: [],
        },
      },
    ],
  });

const queue = ({ pending }: { pending: number }) =>
  buildQueueLagStory({
    pending,
    thresholds: { warningThreshold: 100, criticalThreshold: 500 },
    severity: pending >= 500 ? "critical" : pending >= 100 ? "warning" : "none",
  });

const telemetry = ({ failures }: { failures: number }) =>
  telemetrySourceProblemStory({
    sourceId: "src-1",
    sourceName: "prod-prometheus",
    sourceTypeName: "Prometheus scrape",
    failing: failures > 0,
    consecutiveFailures: failures,
    lastError: failures > 0 ? "connection refused" : null,
  });

const gitops = ({ error }: { error: string | null }) =>
  buildGitopsSyncStory({
    provider: { id: "prov-1", type: "github", target: "acme/ops", syncInterval: 60, typeLabel: "GitHub" },
    error,
  });

const traceSpike = ({ count }: { count: number }) =>
  traceSpikeProblemStory({
    streamId: "stream-1",
    streamName: "Checkout traces",
    errorSpanCount: count,
    threshold: 50,
    trailingAvgPerMinute: 12,
    systemIds: ["sys-1"],
  });

const anomaly = ({ observed, outcome }: { observed: number; outcome: "bad" | "recovered" }) =>
  anomalyProblemStory({
    anomalyKind: "drift",
    systemId: "sys-1",
    systemName: "Checkout",
    fieldPath: "responseTimeMs",
    observedValue: observed,
    baselineMean: 210,
    projectedChange: 86,
    outcome,
  });

const logSpike = ({ count }: { count: number }) =>
  logSpikeProblemStory({
    streamId: "stream-2",
    streamName: "Checkout logs",
    errorFatalCount: count,
    threshold: 100,
    trailingAvgPerMinute: 20,
    linkedSystemIds: ["sys-1"],
  });

const satellite = ({ silentMinutes, back }: { silentMinutes: number; back?: boolean }) =>
  buildSatelliteStory({
    satelliteId: "sat-1",
    name: "office-berlin",
    region: "eu-central",
    lastHeartbeatAt: new Date(at.getTime() - silentMinutes * 60_000),
    condition: back ? "clear" : "bad",
    observedAt: at,
  });

const scrape = ({ failures }: { failures: number }) =>
  scrapeProblemStory({
    streamId: "stream-3",
    streamName: "Centrifugo metrics",
    sourceId: "src-1",
    sourceName: "prod-prometheus",
    failing: failures > 0,
    consecutiveFailures: failures,
    lastError: failures > 0 ? "HTTP 503" : null,
    systemIds: ["sys-1"],
  });

const runFailing = ({ failures }: { failures: number }) =>
  buildRunFailingStory({
    automationId: "auto-1",
    automationName: "Page on-call for checkout",
    runId: "run-9",
    error: "HTTP 500: boom",
    failure: { failedStep: null, consecutiveFailures: failures },
  });

const automationProblem = ({ free, over }: { free: number; over?: boolean }) =>
  buildAutomationProblemStory({
    automationId: "auto-1",
    automationName: "Disk watch",
    runId: "run-2",
    title: "Disk almost full",
    facts: { disk: "/var", free },
    condition: over ? "clear" : "bad",
  });

const vulnerability = ({ score, over }: { score: number; over?: boolean }) =>
  buildVulnerabilityStory({
    advisory: {
      packageName: "lodash",
      advisoryId: "1234",
      title: "Prototype pollution",
      severity: "high",
      vulnerableVersions: "<4.17.21",
      url: null,
      cvssScore: score,
    },
    installedVersion: "4.17.10",
    condition: over ? "clear" : "bad",
  });

const slo = ({ budget, availability }: { budget: number; availability: number }) =>
  sloBreachProblemStory({
    objective: { id: "obj-1", systemId: "sys-1", target: 99.9, windowDays: 30 },
    systemName: "Checkout",
    budgetRemainingPercent: budget,
    availability,
  });

const webhook = ({ failures }: { failures: number }) =>
  buildWebhookDeliveryStory({
    endpoint: "https://hooks.example",
    failing: failures > 0,
    consecutiveFailures: failures,
    lastStatus: failures > 0 ? 500 : 200,
    lastError: null,
    automationId: "auto-1",
    runId: "run-3",
  });

const phoneProvider = ({ failedAlertCalls }: { failedAlertCalls: number }) =>
  buildPhoneProviderStory({
    providerId: "voice-sip.sip",
    providerName: "SIP trunk",
    stage: "sign-in",
    reason: "The phone provider rejected the sign-in.",
    failedAlertCalls,
  });

export const problemStoryCases: ProblemStoryCase[] = [
  {
    kind: "phone provider",
    builder: "buildPhoneProviderStory",
    open: phoneProvider({ failedAlertCalls: 1 }),
    worse: phoneProvider({ failedAlertCalls: 5 }),
  },
  {
    kind: "health check",
    builder: "buildHealthProblemStory",
    open: health({ latencyMs: 900 }),
    worse: health({ latencyMs: 2400 }),
  },
  {
    kind: "queue lag",
    builder: "buildQueueLagStory",
    open: queue({ pending: 640 }),
    worse: queue({ pending: 1870 }),
    ended: queue({ pending: 3 }),
  },
  {
    kind: "telemetry source",
    builder: "telemetrySourceProblemStory",
    open: telemetry({ failures: 4 }),
    worse: telemetry({ failures: 40 }),
    ended: telemetry({ failures: 0 }),
  },
  {
    kind: "gitops sync",
    builder: "buildGitopsSyncStory",
    open: gitops({ error: "Manifest invalid: system.yaml" }),
    ended: gitops({ error: null }),
  },
  {
    kind: "trace spike",
    builder: "traceSpikeProblemStory",
    open: traceSpike({ count: 120 }),
    worse: traceSpike({ count: 1200 }),
  },
  {
    kind: "anomaly",
    builder: "anomalyProblemStory",
    open: anomaly({ observed: 396, outcome: "bad" }),
    worse: anomaly({ observed: 1950, outcome: "bad" }),
    ended: anomaly({ observed: 215, outcome: "recovered" }),
  },
  {
    kind: "log spike",
    builder: "logSpikeProblemStory",
    open: logSpike({ count: 300 }),
    worse: logSpike({ count: 3000 }),
  },
  {
    kind: "satellite offline",
    builder: "buildSatelliteStory",
    open: satellite({ silentMinutes: 10 }),
    worse: satellite({ silentMinutes: 600 }),
    ended: satellite({ silentMinutes: 0, back: true }),
  },
  {
    kind: "metric scrape",
    builder: "scrapeProblemStory",
    open: scrape({ failures: 5 }),
    worse: scrape({ failures: 50 }),
    ended: scrape({ failures: 0 }),
  },
  {
    kind: "automation run failing",
    builder: "buildRunFailingStory",
    open: runFailing({ failures: 1 }),
    worse: runFailing({ failures: 9 }),
  },
  {
    kind: "automation problem",
    builder: "buildAutomationProblemStory",
    open: automationProblem({ free: 3 }),
    worse: automationProblem({ free: 1 }),
    ended: automationProblem({ free: 60, over: true }),
  },
  {
    kind: "broken automation",
    builder: "buildDefinitionAttentionStory",
    open: buildDefinitionAttentionStory({
      automationId: "auto-1",
      automationName: "Nightly report",
      reasons: ["Step 2: This action does not exist."],
    }),
  },
  {
    kind: "script package vulnerability",
    builder: "buildVulnerabilityStory",
    open: vulnerability({ score: 7.4 }),
    worse: vulnerability({ score: 9.8 }),
    ended: vulnerability({ score: 7.4, over: true }),
  },
  {
    kind: "SLO missed",
    builder: "sloBreachProblemStory",
    open: slo({ budget: -12, availability: 99.5 }),
    worse: slo({ budget: -80, availability: 98.1 }),
    ended: slo({ budget: 4, availability: 99.95 }),
  },
  {
    kind: "webhook delivery",
    builder: "buildWebhookDeliveryStory",
    open: webhook({ failures: 6 }),
    worse: webhook({ failures: 60 }),
    ended: webhook({ failures: 0 }),
  },
];
