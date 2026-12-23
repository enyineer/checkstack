import { describe, expect, it } from "bun:test";
import { fixtureStory } from "@checkstack/problems-common/testing";
import { z } from "zod";
import { defineAccessRule, Versioned } from "@checkstack/common";
import { defineProblemKind } from "@checkstack/problems-common";
import { createInMemoryProblems } from "./testing";

const MIN = 60_000;
const meta = { pluginId: "fakesatellite" };
const fixtureSatelliteKind = defineProblemKind({
  plugin: meta,
  id: "disconnected",
  label: "Satellite disconnected",
  description: "A satellite stopped sending heartbeats.",
  icon: "SatelliteDish",
  key: new Versioned({ version: 1, schema: z.object({ satelliteId: z.string() }) }),
  evidence: new Versioned({ version: 1, schema: z.object({ lastSeenAt: z.string() }) }),
  gate: {
    by: "rule",
    rule: defineAccessRule({ plugin: meta, label: "Satellite", labelPlural: "Satellites", resource: "satellite", level: "read", description: "Read" }),
  },
  gateId: (key) => key.satelliteId,
  recovery: { defaultMs: 2 * MIN },
});

describe("createInMemoryProblems (test harness for kinds)", () => {
  it("opens, recovers after the recovery time and calls notify for each due message", async () => {
    const notified: string[] = [];
    const sim = createInMemoryProblems({ kind: fixtureSatelliteKind, notify: async ({ message, problem }) => {
        notified.push(`${message}:${problem.key.satelliteId}`);
      } });
    const base = {
      key: { satelliteId: "sat-1" },
      severity: "error" as const,
      title: "Satellite offline",
      evidence: { lastSeenAt: "x" },
    };
    const opened = await sim.handle.report({ ...base, condition: "bad", story: fixtureStory(), observedAt: sim.date() });
    expect(opened.state).toBe("open");
    await sim.advance(MIN);
    const recovering = await sim.handle.report({ ...base, condition: "clear", observedAt: sim.date() });
    expect(recovering.state).toBe("recovering");
    expect(await sim.handle.findActive({ satelliteId: "sat-1" })).not.toBeNull();
    await sim.advance(2 * MIN);
    expect(await sim.handle.findActive({ satelliteId: "sat-1" })).toBeNull();
    expect(notified).toEqual(["opened:sat-1", "recovered:sat-1"]);
  });

  it("stores the story a report sends, so a kind's story builder can be tested through the harness", async () => {
    const stories: string[] = [];
    const sim = createInMemoryProblems({ kind: fixtureSatelliteKind, notify: async ({ problem }) => {
        stories.push(problem.story.headline.default);
      } });
    await sim.handle.report({
      key: { satelliteId: "sat-1" },
      severity: "error",
      title: "Satellite offline",
      evidence: { lastSeenAt: "x" },
      story: { headline: { key: "t.h", default: "Satellite Berlin is offline" }, findings: [], links: [] },
      condition: "bad",
      observedAt: sim.date(),
    });
    await sim.advance(0);
    expect(stories).toEqual(["Satellite Berlin is offline"]);
  });

  it("findActiveMany maps each key that has an open problem, and omits the rest", async () => {
    const sim = createInMemoryProblems({ kind: fixtureSatelliteKind });
    await sim.handle.report({
      key: { satelliteId: "sat-2" },
      severity: "error",
      title: "Satellite offline",
      evidence: { lastSeenAt: "x" },
      condition: "bad",
      story: fixtureStory(),
      observedAt: sim.date(),
    });
    const found = await sim.handle.findActiveMany([
      { satelliteId: "sat-1" },
      { satelliteId: "sat-2" },
    ]);
    expect(found.get(sim.handle.dedupeKeyOf({ key: { satelliteId: "sat-1" } }))).toBeUndefined();
    expect(found.get(sim.handle.dedupeKeyOf({ key: { satelliteId: "sat-2" } }))?.title).toBe(
      "Satellite offline",
    );
    expect(await sim.handle.findActiveMany([])).toEqual(new Map());
  });

  it("stores a markdown summary as plain text, like the real service", async () => {
    const sim = createInMemoryProblems({ kind: fixtureSatelliteKind });
    await sim.handle.report({
      key: { satelliteId: "sat-1" },
      severity: "error",
      title: "Satellite offline",
      summary: "**eu-west** stopped sending `heartbeat` messages",
      evidence: { lastSeenAt: "x" },
      condition: "bad",
      story: fixtureStory(),
      observedAt: sim.date(),
    });
    expect(sim.problems()[0]!.summary).toBe("eu-west stopped sending heartbeat messages");
  });

  it("failing again inside the recovery time continues silently", async () => {
    const sim = createInMemoryProblems({ kind: fixtureSatelliteKind });
    const base = {
      key: { satelliteId: "sat-1" },
      severity: "error" as const,
      title: "Satellite offline",
      evidence: { lastSeenAt: "x" },
    };
    await sim.handle.report({ ...base, condition: "bad", story: fixtureStory(), observedAt: sim.date() });
    await sim.advance(MIN);
    await sim.handle.report({ ...base, condition: "clear", observedAt: sim.date() });
    await sim.advance(MIN / 2);
    await sim.handle.report({ ...base, condition: "bad", story: fixtureStory(), observedAt: sim.date() });
    expect(sim.messages.map((m) => m.message)).toEqual(["opened"]);
    expect(sim.problems()).toHaveLength(1);
    expect(await sim.handle.deleteForSubject({ satelliteId: "sat-1" })).toBe(1);
  });
});
