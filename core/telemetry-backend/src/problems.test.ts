import { describe, expect, it } from "bun:test";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { canReadProblemOfKind, staticGateFacts } from "@checkstack/problems-common";
import {
  telemetrySourceFailingProblem,
  telemetrySourceHealthAlertType,
  telemetrySourceResource,
} from "@checkstack/telemetry-common";
import {
  buildTelemetrySourceProblemDispatch,
  createTelemetrySourceProblemReporter,
  type TelemetrySourceProblemRow,
} from "./problems";

const MIN = 60_000;

function harness({ intervalSeconds = 120 }: { intervalSeconds?: number | null } = {}) {
  const sent: Array<ReturnType<typeof buildTelemetrySourceProblemDispatch>> = [];
  const sim = createInMemoryProblems({ kind: telemetrySourceFailingProblem, notify: async (context) => void sent.push(buildTelemetrySourceProblemDispatch({ context })), defaultFollowerUserIds: ["admin-1"] });
  const row: TelemetrySourceProblemRow = {
    id: "src-1",
    name: "prod-prometheus",
    sourceTypeId: "metricstream.prometheus",
    sourceTypeName: "Prometheus scrape",
    intervalSeconds,
  };
  const reportHealth = createTelemetrySourceProblemReporter({
    handle: sim.handle,
    loadSource: async (id) => (id === row.id ? row : null),
    now: () => sim.date(),
  });
  const fail = (consecutiveFailures: number) =>
    reportHealth({ sourceId: "src-1", condition: "failing", consecutiveFailures, error: "ECONNREFUSED" });
  return { sim, sent, fail, recover: () => reportHealth({ sourceId: "src-1", condition: "recovered" }) };
}

describe("Telemetry source failing problem", () => {
  it("opens only at the third failure in a row and notifies global source readers", async () => {
    const { sim, sent, fail } = harness();
    await fail(1);
    await fail(2);
    expect(sim.problems()).toHaveLength(0);
    await fail(3);
    expect(sim.problems()[0]!.state).toBe("open");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.alertTypeId).toBe(telemetrySourceHealthAlertType.alertTypeId);
    expect(sent[0]!.title).toBe("Telemetry source failing: prod-prometheus");
    expect(sent[0]!.body).toContain("ECONNREFUSED");
    expect(sent[0]!.defaultFollowerUserIds).toEqual(["admin-1"]);
    expect(sent[0]!.idempotencyKey).toMatch(/^problem:/);
    await fail(4);
    expect(sent).toHaveLength(1);
  });

  it("recovers one pull interval after its first successful run", async () => {
    const { sim, sent, fail, recover } = harness({ intervalSeconds: 300 });
    await fail(3);
    await sim.advance(MIN);
    await recover();
    expect(sim.problems()[0]!.state).toBe("recovering");
    await sim.advance(4 * MIN);
    expect(sim.problems()[0]!.state).toBe("recovering");
    await sim.advance(MIN);
    expect(sim.problems()[0]!.state).toBe("closed");
    expect(sent.map((s) => s.title)).toEqual([
      "Telemetry source failing: prod-prometheus",
      "Telemetry source recovered: prod-prometheus",
    ]);
  });

  it("uses the kind default recovery time for sources without an interval", async () => {
    const { sim, fail, recover } = harness({ intervalSeconds: null });
    await fail(3);
    await recover();
    await sim.advance(5 * MIN);
    expect(sim.problems()[0]!.state).toBe("closed");
  });

  it("ignores health of a source that no longer exists", async () => {
    const { sim } = harness();
    const reportHealth = createTelemetrySourceProblemReporter({
      handle: sim.handle,
      loadSource: async () => null,
    });
    await reportHealth({ sourceId: "gone", condition: "failing", consecutiveFailures: 9, error: "x" });
    expect(sim.problems()).toHaveLength(0);
  });

  it("is readable by readers of that source only (global rule or a team grant)", () => {
    const key = { sourceId: "src-1" };
    const kind = telemetrySourceFailingProblem;
    const read = telemetrySourceResource.rules.read;
    expect(
      canReadProblemOfKind({
        kind,
        key,
        facts: staticGateFacts({
          rules: [read],
          scopes: [{ resourceType: telemetrySourceResource.type, scope: { kind: "all", except: [] } }],
        }),
      }),
    ).toBe(true);
    expect(
      canReadProblemOfKind({
        kind,
        key,
        facts: staticGateFacts({
          scopes: [{ resourceType: telemetrySourceResource.type, scope: { kind: "ids", ids: ["src-1"] } }],
        }),
      }),
    ).toBe(true);
    expect(
      canReadProblemOfKind({
        kind,
        key,
        facts: staticGateFacts({
          scopes: [{ resourceType: telemetrySourceResource.type, scope: { kind: "ids", ids: ["other"] } }],
        }),
      }),
    ).toBe(false);
    expect(canReadProblemOfKind({ kind, key, facts: staticGateFacts({}) })).toBe(false);
    expect(canReadProblemOfKind({ kind, key, facts: staticGateFacts({ isService: true }) })).toBe(true);
    expect(kind.defaultFollowers).toBe("gate-rule-holders");
  });
});
