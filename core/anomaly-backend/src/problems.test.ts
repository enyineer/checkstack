import { describe, expect, it, mock } from "bun:test";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import {
  canReadProblemOfKind,
  staticGateFacts,
} from "@checkstack/problems-common";
import { catalogAccess, catalogResourceTypes } from "@checkstack/catalog-common";
import {
  anomalyAccess,
  anomalyAlertType,
  metricAnomalyProblem,
} from "@checkstack/anomaly-common";
import {
  anomalyProblemReport,
  buildAnomalyProblemDispatch,
  reportAnomalyProblem,
  reportAnomalySuppressionChange,
  type AnomalyProblemEdge,
} from "./problems";

const MIN = 60_000;
/** No open problem to close. */
const closeActive = async () => false;
const logger = { warn: mock(() => {}), debug: mock(() => {}) } as never;
const catalogClient = { getSystem: mock(async () => ({ name: "Payments API" })) } as never;

function harness({ mutedUserIds = [] as string[] } = {}) {
  const sent: Array<ReturnType<typeof buildAnomalyProblemDispatch>> = [];
  const sim = createInMemoryProblems({ kind: metricAnomalyProblem, notify: async (context) => void sent.push(buildAnomalyProblemDispatch({ context, mutedUserIds })) });
  const edge = (e: AnomalyProblemEdge, environmentId: string | null = "env-prod") =>
    sim.handle.report(
      anomalyProblemReport({
        edge: e,
        anomalyKind: e.startsWith("drift") ? "drift" : "spike",
        systemId: "sys-1",
        systemName: "Payments API",
        environmentId,
        configurationId: "cfg-1",
        fieldPath: "collectors.http.request.responseTimeMs",
        observedValue: 250,
        baselineMean: 100,
        startedAt: new Date(sim.now() - 5 * MIN),
        observedAt: sim.date(),
      }),
    );
  return { sim, sent, edge };
}

/** What the detectors do when detection is off for the metric of `edge`. */
const turnOff = ({ problems }: Pick<Parameters<typeof reportAnomalyProblem>[0], "problems">) =>
  reportAnomalyProblem({
    edge: "unwatched",
    anomalyKind: "spike",
    systemId: "sys-1",
    environmentId: "env-prod",
    configurationId: "cfg-1",
    fieldPath: "collectors.http.request.responseTimeMs",
    observedValue: 250,
    baselineMean: 100,
    startedAt: new Date(),
    problems,
    catalogClient,
    logger,
  });

describe("Metric anomaly problem", () => {
  it("opens when an anomaly is confirmed and notifies the system's followers", async () => {
    const { sent, edge } = harness({ mutedUserIds: ["muted-user"] });
    const result = await edge("confirmed");
    expect(result.state).toBe("open");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      alertTypeId: anomalyAlertType.id,
      about: [{ targetTypeId: "catalog.system", resourceKey: "sys-1" }],
      excludeUserIds: ["muted-user"],
      originEnvironmentId: "env-prod",
      importance: "warning",
      title: "Anomaly detected: Payments API",
      collapseKey: "anomaly.anomaly.sys-1.collectors.http.request.responseTimeMs.env-prod",
    });
    expect(sent[0]!.references).toEqual([
      { kind: "problems.problem", id: expect.any(String) },
    ]);
    expect(sent[0]!.action.url).toBe(result.href!);
    expect(sent[0]!.idempotencyKey).toMatch(/^problem:/);
  });

  it("does not call a metric normal when its detection was turned off", async () => {
    const { sim, edge } = harness();
    await edge("confirmed");
    await turnOff({ problems: sim.handle });
    expect(sim.problems()[0]!.state).toBe("closed");
    const closed = sim.messages.at(-1)!.context;
    expect(closed.message).toBe("recovered");
    const sent = buildAnomalyProblemDispatch({ context: closed, mutedUserIds: [], watched: false });
    expect(sent).toMatchObject({ title: "Anomaly closed: Payments API", importance: "info" });
    expect(sent.body).toContain("detection was turned off");
    expect(JSON.stringify(closed.problem.story)).toContain("Anomaly detection was turned off");
    expect(JSON.stringify([sent, closed.problem.story])).not.toContain("back to normal");
  });

  it("opens a new problem when detection is turned on again and the metric is still unusual", async () => {
    const { sim, sent, edge } = harness();
    await edge("confirmed");
    await turnOff({ problems: sim.handle });
    await sim.advance(5 * MIN);
    await edge("confirmed");
    expect(sim.problems().map((problem) => problem.state)).toEqual(["closed", "open"]);
    expect(sent.at(-1)!.title).toBe("Anomaly detected: Payments API");
  });

  it("recovers 10 minutes after the metric is back to normal, with one info message", async () => {
    const { sim, sent, edge } = harness();
    await edge("confirmed");
    await sim.advance(3 * MIN);
    expect((await edge("recovered")).state).toBe("recovering");
    await sim.advance(9 * MIN);
    expect(sent).toHaveLength(1);
    await sim.advance(1 * MIN);
    expect(sim.problems()[0]!.state).toBe("closed");
    expect(sent.map((s) => s.title)).toEqual([
      "Anomaly detected: Payments API",
      "Anomaly recovered: Payments API",
    ]);
    expect(sent[1]!.importance).toBe("info");
  });

  it("a metric that keeps coming back is grouped into one problem (flapping)", async () => {
    const { sim, sent, edge } = harness();
    await edge("confirmed");
    await edge("recovered");
    await sim.advance(11 * MIN);
    await edge("confirmed");
    await edge("recovered");
    await sim.advance(11 * MIN);
    await edge("confirmed");
    expect(sim.problems()).toHaveLength(1);
    expect(sent.map((s) => s.title)).toEqual([
      "Anomaly detected: Payments API",
      "Anomaly recovered: Payments API",
      "Anomaly keeps coming back: Payments API",
    ]);
  });

  it("drifts and spikes of the same field are separate problems", async () => {
    const { sim, edge } = harness();
    await edge("confirmed");
    await edge("drift_confirmed");
    expect(sim.problems()).toHaveLength(2);
    expect(sim.problems()[0]!.title).toBe("Response time above normal on Payments API");
    expect(sim.problems()[1]!.title).toBe("Response time drifting up on Payments API");
  });

  it("speaks in the human label, never the raw field path, and keeps the stored key", async () => {
    const { sim, edge } = harness();
    await edge("confirmed");
    const [problem] = sim.problems();
    expect(problem!.summary).toBe(
      "Response time left its normal range (250 ms, usually about 100 ms).",
    );
    expect(problem!.title).not.toContain("collectors.");
  });

  it("the env-less slice keeps the two-segment collapse key and no origin environment", async () => {
    const { sent, edge } = harness();
    await edge("confirmed", null);
    expect(sent[0]!.collapseKey).toBe(
      "anomaly.anomaly.sys-1.collectors.http.request.responseTimeMs",
    );
    expect("originEnvironmentId" in sent[0]!).toBe(false);
  });

  it("suppressing a confirmed anomaly clears its problem; un-suppressing reopens it", async () => {
    const report = mock(async () => ({ problemId: "p", href: "/problems/p", state: null }));
    const row = {
      systemId: "sys-1",
      environmentId: null,
      configurationId: "cfg-1",
      fieldPath: "latency",
      kind: "spike" as const,
      state: "anomaly",
      observedValue: "250",
      baselineValue: 100,
      startedAt: new Date(),
    };
    await reportAnomalySuppressionChange({ row, suppressed: true, problems: { report, closeActive }, catalogClient, logger });
    await reportAnomalySuppressionChange({ row, suppressed: false, problems: { report, closeActive }, catalogClient, logger });
    await reportAnomalySuppressionChange({
      row: { ...row, state: "suspicious" },
      suppressed: true,
      problems: { report, closeActive },
      catalogClient,
      logger,
    });
    expect(report.mock.calls.map((c) => (c as unknown as [{ condition: string }])[0].condition)).toEqual([
      "clear",
      "bad",
    ]);
  });

  it("a failing report never fails the detector", async () => {
    const report = mock(async () => {
      throw new Error("db down");
    });
    await reportAnomalyProblem({
      edge: "confirmed",
      anomalyKind: "spike",
      systemId: "sys-1",
      environmentId: null,
      configurationId: "cfg-1",
      fieldPath: "latency",
      observedValue: 1,
      baselineMean: 0,
      startedAt: new Date(),
      problems: { report, closeActive },
      catalogClient,
      logger,
    });
    expect(report).toHaveBeenCalledTimes(1);
  });

  describe("read gate (no leak through system access alone)", () => {
    const key = {
      systemId: "sys-1",
      environmentId: null,
      configurationId: "cfg-1",
      fieldPath: "latency",
      anomalyKind: "spike" as const,
    };
    const systemScope = (ids: string[]) => [
      { resourceType: catalogResourceTypes.system, scope: { kind: "ids" as const, ids } },
    ];
    const can = (facts: Parameters<typeof canReadProblemOfKind>[0]["facts"]) =>
      canReadProblemOfKind({ kind: metricAnomalyProblem, key, facts });

    it("a system reader WITHOUT the anomaly rule cannot read it", () => {
      expect(
        can(staticGateFacts({ rules: [catalogAccess.system.read], scopes: systemScope(["sys-1"]) })),
      ).toBe(false);
    });
    it("a system reader WITH the anomaly rule can", () => {
      expect(
        can(
          staticGateFacts({
            rules: [catalogAccess.system.read, anomalyAccess.feed.read],
            scopes: systemScope(["sys-1"]),
          }),
        ),
      ).toBe(true);
    });
    it("a team grant on the system plus the anomaly rule can", () => {
      expect(
        can(staticGateFacts({ rules: [anomalyAccess.feed.read], scopes: systemScope(["sys-1"]) })),
      ).toBe(true);
    });
    it("a grant on another system cannot", () => {
      expect(
        can(staticGateFacts({ rules: [anomalyAccess.feed.read], scopes: systemScope(["sys-2"]) })),
      ).toBe(false);
    });
    it("the anomaly rule alone (no system access) cannot", () => {
      expect(can(staticGateFacts({ rules: [anomalyAccess.feed.read] }))).toBe(false);
    });
    it("a service can", () => {
      expect(can(staticGateFacts({ isService: true }))).toBe(true);
    });
  });
});
