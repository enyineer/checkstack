import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { defineAccessRule } from "@checkstack/common";
import { defineProblemKind } from "@checkstack/problems-common";
import { deferProblemKind } from "./deferred";
import type { ProblemKindHandle, ProblemsExtensionPoint } from "./extension-point";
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

function makeLogger() {
  const warns: string[] = [];
  const errors: string[] = [];
  return {
    warns,
    errors,
    warn: (message: string) => void warns.push(message),
    error: (message: string) => void errors.push(message),
  };
}

const report = (deferred: Pick<ProblemKindHandle<{ scope: string }, { pending: number }>, "report">) =>
  deferred.report({
    key: { scope: "platform" },
    condition: "bad",
    severity: "warning",
    title: "Queue lagging",
    evidence: { pending: 1 },
    observedAt: new Date(Date.UTC(2026, 0, 1)),
  });

const extensionPoint: Pick<ProblemsExtensionPoint, "register"> = {
  register: (registered, registration) => createInMemoryProblems(registered, registration).handle,
};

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
    const logger = makeLogger();
    const real = deferred.registerOn(
      {
        register: (registered, registration) => {
          const sim = createInMemoryProblems(registered, registration);
          sims.push(sim);
          return sim.handle;
        },
      },
      { logger },
    );
    expect(real).toBe(sims[0]!.handle);
    // The pre-init call is logged loudly at registration.
    expect(logger.warns.join("\n")).toContain("1 call(s) were made before init");
    expect(logger.errors).toEqual([]);
    expect((await pending).state).toBe("open");
    expect(await deferred.handle.findActive({ scope: "platform" })).not.toBeNull();
    expect(await deferred.findActive({ scope: "other" })).toBeNull();
  });

  it("GUARD: bounds the calls that wait: overflow is rejected and logged as lost", async () => {
    const deferred = deferProblemKind(kind, {}, { maxPending: 2 });
    const first = report(deferred);
    const second = report(deferred);
    await expect(report(deferred)).rejects.toThrow(/2 calls already wait/);
    const logger = makeLogger();
    deferred.registerOn(extensionPoint, { logger });
    expect((await first).state).toBe("open");
    expect((await second).state).toBe("open");
    expect(logger.errors.join("\n")).toContain("1 call(s) made before init were rejected");
    expect(logger.warns.join("\n")).toContain("2 call(s) were made before init");
  });

  it("GUARD: a call does not wait forever when registerOn is never called", async () => {
    const deferred = deferProblemKind(kind, {}, { waitMs: 5 });
    await expect(report(deferred)).rejects.toThrow(/not registered within 5 ms/);
    // The timed-out call no longer counts against the bound or as released.
    const logger = makeLogger();
    deferred.registerOn(extensionPoint, { logger });
    expect(logger.warns).toEqual([]);
    expect(logger.errors.join("\n")).toContain("1 call(s) made before init were rejected");
  });

  it("forwards directly after registration, logs nothing, and refuses a second registration", async () => {
    const deferred = deferProblemKind(kind);
    const logger = makeLogger();
    deferred.registerOn(extensionPoint, { logger });
    expect((await report(deferred)).state).toBe("open");
    expect(logger.warns).toEqual([]);
    expect(logger.errors).toEqual([]);
    expect(() => deferred.registerOn(extensionPoint, { logger })).toThrow(/already registered/);
  });
});
