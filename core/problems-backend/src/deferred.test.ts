import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { defineAccessRule } from "@checkstack/common";
import { defineProblemKind } from "@checkstack/problems-common";
import { deferProblemKind } from "./deferred";
import { createInMemoryProblems } from "./testing";

const meta = { pluginId: "fakequeue" };
const kind = defineProblemKind(meta, {
  localId: "lag",
  label: "Queue lag",
  description: "Jobs wait too long.",
  icon: "Hourglass",
  key: z.object({ scope: z.string() }),
  evidence: z.object({ pending: z.number() }),
  gate: {
    by: "rule",
    rule: defineAccessRule(meta, { resource: "queue", level: "read", description: "Read" }),
  },
  gateId: (key) => key.scope,
  recovery: { defaultMs: 60_000 },
});

describe("deferProblemKind", () => {
  it("queues calls made before init and forwards them once the kind is registered", async () => {
    const sims: Array<ReturnType<typeof createInMemoryProblems>> = [];
    const deferred = deferProblemKind(kind);
    const pending = deferred.report({
      key: { scope: "platform" },
      condition: "bad",
      severity: "warning",
      title: "Queue lagging",
      evidence: { pending: 900 },
      observedAt: new Date(Date.UTC(2026, 0, 1)),
    });
    const real = deferred.registerOn({
      register: (registered, registration) => {
        const sim = createInMemoryProblems(registered, registration);
        sims.push(sim);
        return sim.handle;
      },
    });
    expect(real).toBe(sims[0]!.handle);
    expect((await pending).state).toBe("open");
    expect(await deferred.handle.findActive({ scope: "platform" })).not.toBeNull();
    expect(await deferred.findActive({ scope: "other" })).toBeNull();
  });
});
