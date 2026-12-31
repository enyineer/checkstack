import { describe, expect, it } from "bun:test";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { measuredValueText, resolveStoredText } from "@checkstack/common";
import { normalizeStory, canReadProblemOfKind, staticGateFacts } from "@checkstack/problems-common";
import {
  satelliteAccess,
  satelliteAlertType,
  satelliteOfflineProblem,
} from "@checkstack/satellite-common";
import { buildSatelliteProblemDispatch, buildSatelliteStory, satelliteProblemReport } from "./problems";

const MIN = 60_000;
const sat = { satelliteId: "sat-1", name: "edge-eu", region: "eu-west-1" };

function harness() {
  const sent: Array<ReturnType<typeof buildSatelliteProblemDispatch>> = [];
  const sim = createInMemoryProblems({ kind: satelliteOfflineProblem, notify: async (context) => void sent.push(buildSatelliteProblemDispatch({ context })), defaultFollowerUserIds: ["admin-1"] });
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
    expect(sent[0]!.alertTypeId).toBe(satelliteAlertType.id);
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
      "Satellite edge-eu is back online",
    ]);
    expect(sent[1]!.importance).toBe("info");
    // Plain words, and no region code (AI-46).
    for (const { title, body } of sent) {
      expect(`${title} ${body}`).not.toMatch(/eu-west-1|heartbeat|executing/i);
      expect(title.split(": ").length).toBeLessThanOrEqual(2);
    }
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

describe("Satellite offline story", () => {
  const base = {
    satelliteId: "sat-1",
    name: "office-berlin",
    region: "eu-central",
    observedAt: new Date("2026-06-01T10:00:00Z"),
  };

  it("names the satellite and how long it has been silent", () => {
    const story = normalizeStory({
      story: buildSatelliteStory({
        ...base,
        lastHeartbeatAt: new Date("2026-06-01T09:51:00Z"),
        condition: "bad",
      }),
    });
    expect(resolveStoredText(story.headline)).toBe("Satellite “office-berlin” has not reported for 9 minutes");
    const item = story.findings[0]!.items[0]!;
    expect(resolveStoredText(story.findings[0]!.symptom)).toBe("Stopped sending heartbeats");
    expect(resolveStoredText(item.label)).toBe("office-berlin");
    expect(item.state).toBe("failing");
    expect(item.facts.map((f) => [resolveStoredText(f.field), measuredValueText({ value: f.value })])).toEqual([
      ["Last heartbeat", "Jun 1, 2026, 9:51 AM UTC"],
      ["Silent for", "9 minutes"],
      ["Region", "eu-central"],
    ]);
  });

  it("handles a satellite that never reported and one that came back", () => {
    const never = buildSatelliteStory({ ...base, lastHeartbeatAt: null, condition: "bad" });
    expect(resolveStoredText(never.headline)).toBe("Satellite “office-berlin” has never reported");
    const back = buildSatelliteStory({ ...base, lastHeartbeatAt: base.observedAt, condition: "clear" });
    expect(resolveStoredText(back.headline)).toBe("Satellite “office-berlin” is back online");
    expect(back.findings[0]!.items[0]!.state).toBe("ok");
  });

  it("keeps stable ids across reports and links the satellite as subject and next step", () => {
    const a = buildSatelliteStory({ ...base, lastHeartbeatAt: null, condition: "bad" });
    const b = buildSatelliteStory({
      ...base,
      lastHeartbeatAt: new Date("2026-06-01T09:00:00Z"),
      condition: "bad",
    });
    const ids = (s: typeof a) => s.findings.map((g) => [g.id, g.items.map((i) => i.id)]);
    expect(ids(a)).toEqual(ids(b));
    expect(a.links.map((l) => [l.namespace, l.kindId, l.resourceId, l.role])).toEqual([
      ["satellite", "satellite", "sat-1", "subject"],
      ["satellite", "satellite", "sat-1", "primary"],
    ]);
    expect(resolveStoredText(a.links[1]!.label)).toBe("Open satellite");
  });

  it("is sent with every report (bad and clear)", () => {
    for (const condition of ["bad", "clear"] as const) {
      const report = satelliteProblemReport({ ...sat, lastHeartbeatAt: null, condition, observedAt: new Date() });
      expect(report.story).toBeDefined();
    }
  });

  it("never puts the satellite id into a visible text", () => {
    const story = buildSatelliteStory({ ...base, lastHeartbeatAt: null, condition: "bad" });
    expect(JSON.stringify(story.headline)).not.toContain("sat-1");
  });
});
