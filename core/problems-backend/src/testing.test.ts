import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { defineAccessRule } from "@checkstack/common";
import { defineProblemKind } from "@checkstack/problems-common";
import { createInMemoryProblems } from "./testing";

const MIN = 60_000;
const meta = { pluginId: "fakesatellite" };
const fixtureSatelliteKind = defineProblemKind(meta, {
  localId: "disconnected",
  label: "Satellite disconnected",
  description: "A satellite stopped sending heartbeats.",
  icon: "SatelliteDish",
  key: z.object({ satelliteId: z.string() }),
  evidence: z.object({ lastSeenAt: z.string() }),
  gate: {
    by: "rule",
    rule: defineAccessRule(meta, { resource: "satellite", level: "read", description: "Read" }),
  },
  gateId: (key) => key.satelliteId,
  recovery: { defaultMs: 2 * MIN },
});

describe("createInMemoryProblems (test harness for kinds)", () => {
  it("opens, recovers after the recovery time and calls notify for each due message", async () => {
    const notified: string[] = [];
    const sim = createInMemoryProblems(fixtureSatelliteKind, {
      notify: async ({ message, problem }) => {
        notified.push(`${message}:${problem.key.satelliteId}`);
      },
    });
    const base = {
      key: { satelliteId: "sat-1" },
      severity: "error" as const,
      title: "Satellite offline",
      evidence: { lastSeenAt: "x" },
    };
    const opened = await sim.handle.report({ ...base, condition: "bad", observedAt: sim.date() });
    expect(opened.state).toBe("open");
    await sim.advance(MIN);
    const recovering = await sim.handle.report({ ...base, condition: "clear", observedAt: sim.date() });
    expect(recovering.state).toBe("recovering");
    expect(await sim.handle.findActive({ satelliteId: "sat-1" })).not.toBeNull();
    await sim.advance(2 * MIN);
    expect(await sim.handle.findActive({ satelliteId: "sat-1" })).toBeNull();
    expect(notified).toEqual(["opened:sat-1", "recovered:sat-1"]);
  });

  it("findActiveMany answers every key in order: the open problem, or null", async () => {
    const sim = createInMemoryProblems(fixtureSatelliteKind);
    await sim.handle.report({
      key: { satelliteId: "sat-2" },
      severity: "error",
      title: "Satellite offline",
      evidence: { lastSeenAt: "x" },
      condition: "bad",
      observedAt: sim.date(),
    });
    const found = await sim.handle.findActiveMany([
      { satelliteId: "sat-1" },
      { satelliteId: "sat-2" },
    ]);
    expect(found[0]).toBeNull();
    expect(found[1]?.title).toBe("Satellite offline");
    expect(await sim.handle.findActiveMany([])).toEqual([]);
  });

  it("stores a markdown summary as plain text, like the real service", async () => {
    const sim = createInMemoryProblems(fixtureSatelliteKind);
    await sim.handle.report({
      key: { satelliteId: "sat-1" },
      severity: "error",
      title: "Satellite offline",
      summary: "**eu-west** stopped sending `heartbeat` messages",
      evidence: { lastSeenAt: "x" },
      condition: "bad",
      observedAt: sim.date(),
    });
    expect(sim.problems()[0]!.summary).toBe("eu-west stopped sending heartbeat messages");
  });

  it("failing again inside the recovery time continues silently", async () => {
    const sim = createInMemoryProblems(fixtureSatelliteKind);
    const base = {
      key: { satelliteId: "sat-1" },
      severity: "error" as const,
      title: "Satellite offline",
      evidence: { lastSeenAt: "x" },
    };
    await sim.handle.report({ ...base, condition: "bad", observedAt: sim.date() });
    await sim.advance(MIN);
    await sim.handle.report({ ...base, condition: "clear", observedAt: sim.date() });
    await sim.advance(MIN / 2);
    await sim.handle.report({ ...base, condition: "bad", observedAt: sim.date() });
    expect(sim.messages.map((m) => m.message)).toEqual(["opened"]);
    expect(sim.problems()).toHaveLength(1);
    expect(await sim.handle.deleteForSubject({ satelliteId: "sat-1" })).toBe(1);
  });
});
