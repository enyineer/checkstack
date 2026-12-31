import { describe, expect, it } from "bun:test";
import { fixtureStory } from "@checkstack/problems-common/testing";
import { z } from "zod";
import { defineAccessRule, Versioned } from "@checkstack/common";
import {
  defineProblemKind,
  type ProblemSummary,
} from "@checkstack/problems-common";
import { deferProblemKind } from "./deferred";
import type {
  ProblemKindExtensionPoint,
  ProblemKindHandle,
} from "./extension-points";

const meta = { pluginId: "fakequeue" };
type Key = { scope: string };
type Evidence = { pending: number };
const kind = defineProblemKind({
  plugin: meta,
  id: "lag",
  label: "Queue lag",
  description: "Jobs wait too long.",
  icon: "Hourglass",
  key: new Versioned({ version: 1, schema: z.object({ scope: z.string() }) }),
  evidence: new Versioned({
    version: 1,
    schema: z.object({ pending: z.number() }),
  }),
  gate: {
    by: "rule",
    rule: defineAccessRule({
      plugin: meta, label: "Queue", labelPlural: "Queues",
      resource: "queue",
      level: "read",
      description: "Read",
    }),
  },
  gateId: (key) => key.scope,
  recovery: { defaultMs: 60_000 },
});

const summary = (title: string): ProblemSummary =>
  ({ id: "p1", title }) as ProblemSummary;

/** A fake platform handle: one open problem per scope. */
function fakeHandle(): ProblemKindHandle<Key, Evidence> {
  const open = new Map<string, ProblemSummary>();
  return {
    report: async ({ key, title }) => {
      open.set(kind.dedupeKey(key), summary(title));
      return { problemId: "p1", href: "/problems/p1", state: "open" };
    },
    deleteForSubject: async () => 0,
    listActiveKeys: async () => [],
    closeActive: async ({ key }) => open.delete(kind.dedupeKey(key)),
    findActive: async (key) => open.get(kind.dedupeKey(key)) ?? null,
    findActiveMany: async (keys) =>
      new Map(
        keys.flatMap((key) => {
          const found = open.get(kind.dedupeKey(key));
          return found ? [[kind.dedupeKey(key), found] as const] : [];
        }),
      ),
    findActiveEvidence: async () => null,
    correctWording: async () => 0,
    dedupeKeyOf: ({ key }) => kind.dedupeKey(key),
  };
}

const extensionPoint: ProblemKindExtensionPoint = {
  register: () => fakeHandle() as never,
};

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

const report = (deferred: Pick<ProblemKindHandle<Key, Evidence>, "report">) =>
  deferred.report({
    key: { scope: "platform" },
    condition: "bad",
    story: fixtureStory(),
    severity: "warning",
    title: "Queue lagging",
    evidence: { pending: 1 },
    observedAt: new Date(Date.UTC(2026, 0, 1)),
  });

describe("deferProblemKind", () => {
  it("queues calls made before init and forwards them once the kind is registered", async () => {
    const deferred = deferProblemKind({ kind });
    const pending = report(deferred);
    const logger = makeLogger();
    const real = fakeHandle();
    const returned = deferred.registerOn({
      extensionPoint: { register: () => real as never },
      logger,
    });
    expect(returned).toBe(real);
    // The pre-init call is logged loudly at registration.
    expect(logger.warns.join("\n")).toContain(
      "1 call(s) were made before init",
    );
    expect(logger.errors).toEqual([]);
    expect((await pending).state).toBe("open");
    expect(
      await deferred.handle.findActive({ scope: "platform" }),
    ).not.toBeNull();
    expect(await deferred.findActive({ scope: "other" })).toBeNull();
  });

  it("GUARD: bounds the calls that wait: overflow is rejected and logged as lost", async () => {
    const deferred = deferProblemKind({ kind, limits: { maxPending: 2 } });
    const first = report(deferred);
    const second = report(deferred);
    await expect(report(deferred)).rejects.toThrow(/2 calls already wait/);
    const logger = makeLogger();
    deferred.registerOn({ extensionPoint, logger });
    expect((await first).state).toBe("open");
    expect((await second).state).toBe("open");
    expect(logger.errors.join("\n")).toContain(
      "1 call(s) made before init were rejected",
    );
    expect(logger.warns.join("\n")).toContain(
      "2 call(s) were made before init",
    );
  });

  it("GUARD: a call does not wait forever when registerOn is never called", async () => {
    const deferred = deferProblemKind({ kind, limits: { waitMs: 5 } });
    await expect(report(deferred)).rejects.toThrow(
      /not registered within 5 ms/,
    );
    // The timed-out call no longer counts against the bound or as released.
    const logger = makeLogger();
    deferred.registerOn({ extensionPoint, logger });
    expect(logger.warns).toEqual([]);
    expect(logger.errors.join("\n")).toContain(
      "1 call(s) made before init were rejected",
    );
  });

  it("forwards directly after registration, logs nothing, and refuses a second registration", async () => {
    const deferred = deferProblemKind({ kind });
    const logger = makeLogger();
    deferred.registerOn({ extensionPoint, logger });
    expect((await report(deferred)).state).toBe("open");
    expect(logger.warns).toEqual([]);
    expect(logger.errors).toEqual([]);
    expect(() => deferred.registerOn({ extensionPoint, logger })).toThrow(
      /already registered/,
    );
  });

  it("dedupeKeyOf needs no registration", () => {
    const deferred = deferProblemKind({ kind });
    expect(deferred.dedupeKeyOf({ key: { scope: "platform" } })).toBe(
      '{"scope":"platform"}',
    );
  });
});
