import { queryRows } from "./pg-rows.ts";
import pg from "pg";
import { resolveStoredText } from "@checkstack/common";
import { diffStories, normalizeStory, type ProblemStory, type ProblemStoryInput } from "@checkstack/problems-common";
import { anomalyProblemReport } from "@checkstack/anomaly-backend/src/problems.ts";
import { buildAutomationProblemStory, buildRunFailingStory } from "@checkstack/automation-backend/src/problems.ts";
import { buildGitopsSyncStory } from "@checkstack/gitops-backend/src/problems.ts";
import { buildHealthProblemStory } from "@checkstack/healthcheck-backend/src/problem-story.ts";
import { buildWebhookDeliveryStory } from "@checkstack/integration-webhook-backend/src/delivery-health.ts";
import { buildQueueLagStory } from "@checkstack/queue-backend/src/problems.ts";
import { satelliteProblemReport } from "@checkstack/satellite-backend/src/problems.ts";
import { buildVulnerabilityStory } from "@checkstack/script-packages-backend/src/problems.ts";
import { sloBreachProblemReport } from "@checkstack/slo-backend/src/problems.ts";
// These packages export only their index, so their sources are read by path.
import { logSpikeProblemReport } from "../../../logstream-backend/src/problems.ts";
import { scrapeProblemReport } from "../../../metricstream-backend/src/problems.ts";
import { telemetrySourceProblemStory } from "../../../telemetry-backend/src/problem-story.ts";
import { traceSpikeProblemReport } from "../../../tracestream-backend/src/problems.ts";

const queue = (pending: number, severity: "critical" | "warning" | "none") => buildQueueLagStory({ pending, thresholds: { warningThreshold: 500, criticalThreshold: 1000 }, severity });

/**
 * Problems of every kind, open and closed. Each story is built by the plugin
 * that owns the kind (at open, and again with later values), and compared by
 * the platform, so the detail page shows what a real problem shows.
 */

const HOUR = 3_600_000;

interface SeedProblem {
  kind: string;
  state: "open" | "recovering" | "flapping" | "closed";
  severity: "critical" | "error" | "warning" | "info";
  title: string;
  summary: string;
  systemId?: string;
  agoH: number;
  closedAgoH?: number;
  atOpen: ProblemStoryInput;
  later?: ProblemStoryInput;
  responder?: boolean;
  flaps?: number;
}

function required(story: ProblemStoryInput | undefined): ProblemStoryInput {
  if (!story) throw new Error("The product built no story for a seeded problem");
  return story;
}

interface Ids {
  system: (name: string) => string;
  satellite: { id: string; name: string; region: string };
  logStream: { id: string; name: string };
  metricStream: { id: string; name: string };
  traceStream: { id: string; name: string };
  source: { id: string; name: string };
  provider: { id: string; target: string };
  objective: { id: string; systemId: string; target: number; windowDays: number; systemName: string };
  automation: { id: string; name: string; runId: string };
  check: (name: string) => { id: string; systemId: string };
  run: (checkId: string) => string | undefined;
}

/** A stored run of an HTTP check with one item per request, as the executor writes it. */
function httpRun({ statuses }: { statuses: Record<string, number> }): Record<string, unknown> {
  return {
    status: "unhealthy",
    metadata: {
      connected: true,
      collectors: Object.fromEntries(
        Object.entries(statuses).map(([path, status]) => {
          const failed = status !== 200;
          return [path, {
            statusCode: status,
            _collectorId: "healthcheck-http.request",
            _assertions: [{ key: "statusCode|equals|200", field: "statusCode", operator: "equals", value: "200", valueType: "number", passed: !failed, state: failed ? "fail" : "pass", actual: String(status), ruleId: "status" }],
            _verdict: { verdict: failed ? "unhealthy" : "healthy", decidedBy: failed ? ["status"] : [], groups: [] },
          }];
        }),
      ),
    },
  };
}

function httpStory({ checkName, configurationId, systemId, runId, statuses }: { checkName: string; configurationId: string; systemId: string; runId?: string; statuses: Record<string, number> }): ProblemStoryInput {
  return buildHealthProblemStory({
    checkName,
    configurationId,
    systemId,
    ...(runId ? { runId } : {}),
    run: httpRun({ statuses }),
    collectors: Object.keys(statuses).map((path, order) => ({
      entryId: path,
      label: "HTTP request",
      instanceLabel: `GET ${path}`,
      collectorId: "healthcheck-http.request",
      instanceNoun: { singular: "request", plural: "requests" },
      order,
      contract: { assertable: [{ field: "statusCode", label: "Status code", symptom: "returned an unexpected status code", kind: "number" }], defaults: [] },
    })),
  });
}

function problems({ ids, now }: { ids: Ids; now: number }): SeedProblem[] {
  const at = (hoursAgo: number): Date => new Date(now - hoursAgo * HOUR);
  const checkout = ids.system("checkout-api");
  const health = (name: string, before: Record<string, number>, after: Record<string, number>) => {
    const check = ids.check(name);
    const base = { checkName: name, configurationId: check.id, systemId: check.systemId, runId: ids.run(check.id) };
    return { systemId: check.systemId, atOpen: httpStory({ ...base, statuses: before }), later: httpStory({ ...base, statuses: after }) };
  };
  const anomaly = (observed: number, hoursAgo: number, edge: "confirmed" | "recovered" = "confirmed") =>
    anomalyProblemReport({ edge, anomalyKind: "spike", systemId: checkout, systemName: "checkout-api", environmentId: null, configurationId: ids.check("Checkout API health").id, fieldPath: "latencyMs", observedValue: observed, baselineMean: 204, startedAt: at(hoursAgo), observedAt: at(hoursAgo) });
  const drift = (observed: number, hoursAgo: number) =>
    anomalyProblemReport({ edge: "drift_confirmed", anomalyKind: "drift", systemId: checkout, systemName: "checkout-api", environmentId: null, configurationId: ids.check("Checkout API health").id, fieldPath: "latencyMs", observedValue: observed, baselineMean: 204, projectedChange: 86, startedAt: at(hoursAgo), observedAt: at(hoursAgo) });
  const logs = (count: number, hoursAgo: number) =>
    logSpikeProblemReport({ event: { streamId: ids.logStream.id, type: "spike", ts: at(hoursAgo), detail: { errorFatalCount: count, threshold: 20, trailingAvgPerMinute: 4, minuteStart: at(hoursAgo).toISOString() } }, stream: { name: ids.logStream.name, environmentId: null }, linkedSystemIds: [checkout] });
  const traces = (count: number, hoursAgo: number) =>
    traceSpikeProblemReport({ event: { streamId: ids.traceStream.id, type: "error_spike", ts: at(hoursAgo), detail: { errorSpanCount: count, threshold: 15, trailingAvgPerMinute: 3, minuteStart: at(hoursAgo).toISOString() } }, stream: { name: ids.traceStream.name, environmentId: null }, systemIds: [checkout] });
  const satellite = (condition: "bad" | "clear", silentHours: number, hoursAgo: number) =>
    satelliteProblemReport({ satelliteId: ids.satellite.id, name: ids.satellite.name, region: ids.satellite.region, lastHeartbeatAt: at(hoursAgo + silentHours), condition, observedAt: at(hoursAgo) });
  const slo = (budget: number, availability: number, hoursAgo: number) =>
    sloBreachProblemReport({ objective: ids.objective, systemName: ids.objective.systemName, budgetRemainingPercent: budget, availability, evaluatedAt: at(hoursAgo) });
  const scrape = (condition: "failing" | "recovered", failures: number, error: string | null, hoursAgo: number) =>
    scrapeProblemReport({ event: { condition, streamId: ids.metricStream.id, sourceId: ids.source.id, sourceName: "checkout-api:9100", consecutiveFailures: failures, error, at: at(hoursAgo) }, stream: { name: ids.metricStream.name, environmentId: null }, systemIds: [checkout] });
  const gitops = (error: string | null) => buildGitopsSyncStory({ provider: { id: ids.provider.id, type: "gitops-github.github", target: ids.provider.target, syncInterval: 300, typeLabel: "GitHub" }, error });
  const source = (failing: boolean, failures: number, lastError: string | null) => telemetrySourceProblemStory({ sourceId: ids.source.id, sourceName: "Prometheus (eu)", sourceTypeName: "Prometheus scrape", failing, consecutiveFailures: failures, lastError });
  const advisory = { packageName: "lodash", advisoryId: "GHSA-35jh-r3h4-6jhm", title: "Command Injection in lodash", severity: "high" as const, vulnerableVersions: "<4.17.21", url: "https://github.com/advisories/GHSA-35jh-r3h4-6jhm", cvssScore: 7.2 };
  const vulnerability = (condition: "bad" | "clear") => buildVulnerabilityStory({ advisory, installedVersion: condition === "bad" ? "4.17.20" : "4.17.21", condition });
  const webhook = (failing: boolean, failures: number, lastStatus: number | null, lastError: string | null) =>
    buildWebhookDeliveryStory({ endpoint: "https://hooks.acme.dev/deploys", failing, consecutiveFailures: failures, lastStatus, lastError, automationId: ids.automation.id, runId: ids.automation.runId });
  const runFailing = (count: number) =>
    buildRunFailingStory({ automationId: ids.automation.id, automationName: ids.automation.name, runId: ids.automation.runId, error: "The system this step points to no longer exists. Pick another system in the automation.", failure: { failedStep: { path: "actions[0]", label: { key: "catalog.update_metadata", default: "Update system metadata" } }, consecutiveFailures: count } });
  const custom = (facts: Record<string, string | number | boolean | null>, condition: "bad" | "clear" = "bad") =>
    buildAutomationProblemStory({ automationId: ids.automation.id, automationName: "Watch the nightly export", runId: ids.automation.runId, title: "The nightly export is late", facts, condition });

  const anomalyOpen = anomaly(612, 3);
  const driftOpen = drift(388, 26);
  const logOpen = logs(142, 1.2);
  const traceOpen = traces(31, 7);
  const satelliteOpen = satellite("bad", 0.1, 3);
  const sloOpen = slo(-4, 99.89, 75);
  const scrapeOpen = scrape("failing", 3, "connect ECONNREFUSED 10.0.4.12:9100", 6);
  return [
    { kind: "healthcheck.check-failing", state: "open", severity: "critical", title: "Checkout API health failing on checkout-api", summary: "Status code should be 200, but was 503", agoH: 0.45, responder: true, ...health("Checkout API health", { "/healthz": 503, "/readyz": 503, "/version": 200 }, { "/healthz": 503, "/readyz": 200, "/version": 500 }) },
    { kind: "healthcheck.check-failing", state: "open", severity: "error", title: "Search API failing on search-service", summary: "Status code should be 200, but was 500", agoH: 5, ...health("Search API", { "/health": 500 }, { "/health": 500 }) },
    { kind: "healthcheck.check-failing", state: "flapping", severity: "warning", title: "Storefront homepage failing on web-storefront", summary: "Status code should be 200, but was 502", agoH: 20, flaps: 7, ...health("Storefront homepage", { "/": 502 }, { "/": 502 }) },
    { kind: "healthcheck.check-failing", state: "closed", severity: "error", title: "Search API failing on search-service", summary: "Status code should be 200, but was 503", agoH: 52, closedAgoH: 49, ...health("Search API", { "/health": 503, "/suggest": 503 }, { "/health": 200, "/suggest": 503 }) },
    { kind: "anomaly.metric-anomaly", state: "open", severity: "warning", title: anomalyOpen.title ?? "", summary: anomalyOpen.summary ?? "", systemId: checkout, agoH: 3, atOpen: required(anomalyOpen.story), later: required(anomaly(733, 0.2).story) },
    { kind: "anomaly.metric-anomaly", state: "closed", severity: "warning", title: driftOpen.title ?? "", summary: driftOpen.summary ?? "", systemId: checkout, agoH: 26, closedAgoH: 20, atOpen: required(driftOpen.story), later: required(drift(396, 21).story) },
    { kind: "logstream.error-spike", state: "open", severity: "warning", title: logOpen?.title ?? "", summary: logOpen?.summary ?? "", systemId: checkout, agoH: 1.2, atOpen: required(logOpen?.story), later: required(logs(268, 0.1)?.story) },
    { kind: "logstream.error-spike", state: "closed", severity: "warning", title: logOpen?.title ?? "", summary: logOpen?.summary ?? "", systemId: checkout, agoH: 74, closedAgoH: 73, atOpen: required(logs(88, 74)?.story), later: required(logs(31, 73.2)?.story) },
    { kind: "tracestream.error-spike", state: "recovering", severity: "warning", title: traceOpen?.title ?? "", summary: traceOpen?.summary ?? "", systemId: checkout, agoH: 7, atOpen: required(traceOpen?.story), later: required(traces(19, 6)?.story) },
    { kind: "tracestream.error-spike", state: "closed", severity: "warning", title: traceOpen?.title ?? "", summary: traceOpen?.summary ?? "", systemId: checkout, agoH: 90, closedAgoH: 89, atOpen: required(traces(44, 90)?.story) },
    { kind: "satellite.offline", state: "open", severity: "error", title: satelliteOpen.title ?? "", summary: satelliteOpen.summary ?? "", agoH: 3, atOpen: required(satelliteOpen.story), later: required(satellite("bad", 3, 0.1).story) },
    { kind: "satellite.offline", state: "closed", severity: "error", title: satelliteOpen.title ?? "", summary: satelliteOpen.summary ?? "", agoH: 120, closedAgoH: 118, atOpen: required(satellite("bad", 0.1, 120).story), later: required(satellite("clear", 0, 118).story) },
    { kind: "slo.breach", state: "closed", severity: "critical", title: sloOpen.title ?? "", summary: sloOpen.summary ?? "", systemId: ids.objective.systemId, agoH: 75, closedAgoH: 31, atOpen: required(sloOpen.story), later: required(slo(3, 99.91, 31).story) },
    { kind: "queue.lag", state: "open", severity: "error", title: "Background jobs are piling up", summary: "1,870 jobs are waiting.", agoH: 0.4, atOpen: queue(640, "warning"), later: queue(1870, "critical") },
    { kind: "queue.lag", state: "closed", severity: "warning", title: "Background jobs are piling up", summary: "1,240 jobs were waiting.", agoH: 30, closedAgoH: 29, atOpen: queue(1240, "critical"), later: queue(12, "none") },
    { kind: "telemetry.source-failing", state: "open", severity: "warning", title: "Telemetry source failing: Prometheus (eu)", summary: "The last 11 pulls failed.", agoH: 9, atOpen: source(true, 5, "connect ETIMEDOUT 10.0.8.4:9090"), later: source(true, 11, "Request failed with status 401") },
    { kind: "telemetry.source-failing", state: "closed", severity: "warning", title: "Telemetry source failing: Prometheus (eu)", summary: "The last 5 pulls failed.", agoH: 140, closedAgoH: 139, atOpen: source(true, 5, "connect ETIMEDOUT 10.0.8.4:9090"), later: source(false, 0, null) },
    { kind: "gitops.sync-failing", state: "open", severity: "warning", title: `GitOps sync failing: ${ids.provider.target}`, summary: "Bad credentials", agoH: 14, atOpen: gitops("Error: Request failed with status 502"), later: gitops("HttpError: Bad credentials") },
    { kind: "gitops.sync-failing", state: "closed", severity: "warning", title: `GitOps sync failing: ${ids.provider.target}`, summary: "Bad credentials", agoH: 200, closedAgoH: 196, atOpen: gitops("HttpError: Bad credentials"), later: gitops(null) },
    { kind: "script-packages.vulnerability", state: "open", severity: "warning", title: "High vulnerability in lodash", summary: advisory.title, agoH: 40, atOpen: vulnerability("bad") },
    { kind: "script-packages.vulnerability", state: "closed", severity: "warning", title: "High vulnerability in lodash", summary: advisory.title, agoH: 400, closedAgoH: 380, atOpen: vulnerability("bad"), later: vulnerability("clear") },
    { kind: "integration-webhook.delivery-failing", state: "open", severity: "warning", title: "Webhook deliveries failing: https://hooks.acme.dev/deploys", summary: "12 deliveries in a row failed.", agoH: 2, atOpen: webhook(true, 5, 500, "Internal Server Error"), later: webhook(true, 12, 503, "Service Unavailable") },
    { kind: "integration-webhook.delivery-failing", state: "closed", severity: "warning", title: "Webhook deliveries failing: https://hooks.acme.dev/deploys", summary: "5 deliveries in a row failed.", agoH: 98, closedAgoH: 96, atOpen: webhook(true, 5, null, "connect ETIMEDOUT"), later: webhook(false, 0, 200, null) },
    { kind: "automation.run-failing", state: "closed", severity: "warning", title: `Automation failing: ${ids.automation.name}`, summary: "The last run failed.", agoH: 60, closedAgoH: 55, atOpen: runFailing(1), later: runFailing(4) },
    { kind: "automation.problem", state: "open", severity: "warning", title: "The nightly export is late", summary: "Opened by the automation 'Watch the nightly export'.", agoH: 1.6, atOpen: custom({ "Expected at": "02:00 UTC", "Rows exported": 0 }), later: custom({ "Expected at": "02:00 UTC", "Rows exported": 18_240 }) },
    { kind: "automation.problem", state: "closed", severity: "warning", title: "The nightly export is late", summary: "Opened by the automation 'Watch the nightly export'.", agoH: 50, closedAgoH: 48, atOpen: custom({ "Rows exported": 0 }), later: custom({ "Rows exported": 412_008 }, "clear") },
    { kind: "metricstream.scrape-failing", state: "open", severity: "error", title: scrapeOpen.title ?? "", summary: scrapeOpen.summary ?? "", systemId: checkout, agoH: 6, atOpen: required(scrapeOpen.story), later: required(scrape("failing", 41, "Request timed out after 10000 ms", 0.1).story) },
    { kind: "metricstream.scrape-failing", state: "closed", severity: "error", title: scrapeOpen.title ?? "", summary: scrapeOpen.summary ?? "", systemId: checkout, agoH: 160, closedAgoH: 158, atOpen: required(scrapeOpen.story), later: required(scrape("recovered", 0, null, 158).story) },
  ];
}

function need<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`Seeded ${what} is missing`);
  return value;
}

async function readIds({ pool }: { pool: pg.Pool }): Promise<Ids> {
  const rows = <T>(sql: string): Promise<T[]> => queryRows<T>({ pool, sql });
  const first = async <T>(sql: string): Promise<T> => {
    const [row] = await rows<T>(sql);
    if (!row) throw new Error(`No seeded row for: ${sql}`);
    return row;
  };
  const systems = await rows<{ id: string; name: string }>(`select id, name from plugin_catalog.systems`);
  const checks = await rows<{ id: string; name: string; systemId: string }>(`select c.id, c.name, a.system_id as "systemId" from plugin_healthcheck.health_check_configurations c join plugin_healthcheck.system_health_checks a on a.configuration_id = c.id`);
  const runs = await rows<{ id: string; check: string }>(`select distinct on (configuration_id) id, configuration_id as "check" from plugin_healthcheck.health_check_runs where status <> 'healthy' order by configuration_id, timestamp desc`);
  const objective = await first<{ id: string; systemId: string; target: number; windowDays: number }>(`select id, system_id as "systemId", target, window_days as "windowDays" from plugin_slo.slo_objectives order by created_at limit 1`);
  return {
    system: (name) => need(systems.find((s) => s.name === name)?.id, `system ${name}`),
    satellite: await first(`select id, name, region from plugin_satellite.satellites where name = 'US East'`),
    logStream: await first(`select id, name from plugin_logstream.log_streams limit 1`),
    metricStream: await first(`select id, name from plugin_metricstream.metric_streams limit 1`),
    traceStream: await first(`select id, name from plugin_tracestream.trace_streams limit 1`),
    source: await first(`select id, name from plugin_telemetry.telemetry_sources limit 1`),
    provider: await first(`select id, target from plugin_gitops.providers where type = 'gitops-github.github'`),
    objective: { ...objective, systemName: need(systems.find((s) => s.id === objective.systemId)?.name, "SLO system") },
    automation: await first(`select a.id, a.name, r.id as "runId" from plugin_automation.automations a join plugin_automation.automation_runs r on r.automation_id = a.id where r.status = 'failed' order by r.started_at limit 1`),
    check: (name) => need(checks.find((c) => c.name === name), `check ${name}`),
    run: (checkId) => runs.find((r) => r.check === checkId)?.id,
  };
}

/** (Re)write the seeded problems. The ones the product opened itself stay. */
export async function seedProblems({ databaseUrl, adminUserId }: { databaseUrl: string; adminUserId: string }): Promise<void> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    const now = Date.now();
    const list = problems({ ids: await readIds({ pool }), now });
    await pool.query(`delete from plugin_problems.problem_events where problem_id in (select id from plugin_problems.problems where key ? 'qa')`);
    await pool.query(`delete from plugin_problems.problems where key ? 'qa'`);
    for (const p of list) {
      const openedAt = new Date(now - p.agoH * HOUR);
      const closedAt = p.closedAgoH === undefined ? null : new Date(now - p.closedAgoH * HOUR);
      const atOpen: ProblemStory = normalizeStory({ story: p.atOpen });
      const latest = normalizeStory({ story: p.later ?? p.atOpen });
      const story = { ...latest, trend: diffStories({ atOpen, later: latest }).trend };
      const key = JSON.stringify({ qa: `${p.title} ${p.state}` });
      const inserted = await pool.query(
        `insert into plugin_problems.problems
         (kind_id, dedupe_key, key, gate_id, system_id, state, severity, title, summary, opened_at, last_bad_at, closed_at, flap_count, flap_started_at, occurrence, recovery_ms,
          evidence_at_open, evidence_latest, story_at_open, story_latest, story_at_close, observed_at, open_notified, seq, responder_user_id, recovering_since)
         values ($1,$2::text,$2::text::jsonb,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,1,3600000,'{}','{}',$14,$15,$16,$10,true,$17,$18,$19) returning id`,
        [p.kind, key, p.systemId ?? "qa", p.systemId ?? null, p.state, p.severity, p.title, p.summary, openedAt, closedAt ?? new Date(now - 60_000), closedAt, p.flaps ?? 0, p.flaps ? openedAt : null, JSON.stringify(atOpen), JSON.stringify(story), closedAt ? JSON.stringify(story) : null, closedAt ? 2 : 1, p.responder ? adminUserId : null, p.state === "recovering" ? new Date(now - 0.2 * HOUR) : null],
      );
      const id = inserted.rows[0].id as string;
      await pool.query(`insert into plugin_problems.problem_events (problem_id, seq, at, type, severity, note) values ($1,1,$2,'opened',$3,$4)`, [id, openedAt, p.severity, resolveStoredText(atOpen.headline)]);
      if (closedAt) await pool.query(`insert into plugin_problems.problem_events (problem_id, seq, at, type, severity, note) values ($1,2,$2,'closed',null,null)`, [id, closedAt]);
    }
  } finally {
    await pool.end();
  }
}
