import { describe, expect, it } from "bun:test";
import { createInMemoryProblems } from "@checkstack/problems-backend/src/testing";
import { canReadProblemOfKind, staticGateFacts } from "@checkstack/problems-common";
import {
  satelliteAccess,
  satelliteAlertType,
  satelliteOfflineProblem,
} from "@checkstack/satellite-common";
import { buildSatelliteProblemDispatch, satelliteProblemReport } from "./problems";

const MIN = 60_000;
const sat = { satelliteId: "sat-1", name: "edge-eu", region: "eu-west-1" };

function harness() {
  const sent: Array<ReturnType<typeof buildSatelliteProblemDispatch>> = [];
  const sim = createInMemoryProblems(
    satelliteOfflineProblem,
    { notify: async (context) => void sent.push(buildSatelliteProblemDispatch({ context })) },
    { defaultFollowerUserIds: ["admin-1"] },
  );
  const report = (condition: "bad" | "clear") =>
    sim.handle.report(
      satelliteProblemReport({
        ...sat,
        lastHeartbeatAt: new Date(sim.now() - 2 * MIN),
        condition,
        observedAt: sim.date(),
      }),
    );
  return { sim, sent, report };
}

describe("Satellite offline problem", () => {
  it("opens on the heartbeat-lost edge and tells satellite readers without a follow", async () => {
    const { sent, report } = harness();
    const result = await report("bad");
    expect(result.state).toBe("open");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.alertTypeId).toBe(satelliteAlertType.alertTypeId);
    expect(sent[0]!.title).toBe("Satellite offline: edge-eu");
    expect(sent[0]!.importance).toBe("warning");
    expect(sent[0]!.defaultFollowerUserIds).toEqual(["admin-1"]);
    expect(sent[0]!.idempotencyKey).toMatch(/^problem:/);
    expect(sent[0]!.action.url).toBe(result.href!);
  });

  it("recovers 2 minutes after it reconnects, with one 'online' message", async () => {
    const { sim, sent, report } = harness();
    await report("bad");
    await sim.advance(5 * MIN);
    expect((await report("clear")).state).toBe("recovering");
    await sim.advance(2 * MIN);
    expect(sim.problems()[0]!.state).toBe("closed");
    expect(sent.map((s) => s.title)).toEqual([
      "Satellite offline: edge-eu",
      "Satellite online: edge-eu",
    ]);
    expect(sent[1]!.importance).toBe("info");
  });

  it("a routine reconnect with nothing open notifies nobody", async () => {
    const { sim, sent, report } = harness();
    expect((await report("clear")).problemId).toBeNull();
    expect(sim.problems()).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("is deleted with its satellite", async () => {
    const { sim, report } = harness();
    await report("bad");
    expect(await sim.handle.deleteForSubject({ satelliteId: "sat-1" })).toBe(1);
  });

  it("is readable only with the global satellite read rule (no leak through system grants)", () => {
    const key = { satelliteId: "sat-1" };
    expect(
      canReadProblemOfKind({
        kind: satelliteOfflineProblem,
        key,
        facts: staticGateFacts({ rules: [satelliteAccess.satellite.read] }),
      }),
    ).toBe(true);
    expect(
      canReadProblemOfKind({
        kind: satelliteOfflineProblem,
        key,
        facts: staticGateFacts({ rules: [satelliteAccess.satellite.manage] }),
      }),
    ).toBe(false);
    expect(
      canReadProblemOfKind({ kind: satelliteOfflineProblem, key, facts: staticGateFacts({}) }),
    ).toBe(false);
    expect(
      canReadProblemOfKind({
        kind: satelliteOfflineProblem,
        key,
        facts: staticGateFacts({ isService: true }),
      }),
    ).toBe(true);
    expect(satelliteOfflineProblem.defaultFollowers).toBe("gate-rule-holders");
  });
});
