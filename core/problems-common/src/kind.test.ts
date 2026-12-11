import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { canonicalJson, defineProblemKind, eraseProblemKind } from "./kind";
import { automaticRecoveryMs, deriveProblemWindows } from "./windows";
import { fixtureHealthKind, fixtureSatelliteKind, fixtureSystemRead, fixtureSystemType } from "./test-fixtures";

describe("defineProblemKind", () => {
  it("qualifies the kind id with the plugin id", () => {
    expect(fixtureHealthKind.kindId).toBe("fakehealth.system-health");
  });

  it("rejects a dotted local id", () => {
    expect(() =>
      defineProblemKind({ pluginId: "p" }, {
        localId: "a.b",
        label: "x",
        description: "x",
        icon: "X",
        key: z.object({ id: z.string() }),
        evidence: z.object({}),
        gate: { by: "resource", resourceType: fixtureSystemType, rule: fixtureSystemRead },
        gateId: (key) => key.id,
        recovery: { defaultMs: 0 },
      }),
    ).toThrow();
  });

  it("derives the environment from key.environmentId and null otherwise", () => {
    expect(fixtureHealthKind.environmentId({ systemId: "s", environmentId: "prod" })).toBe("prod");
    expect(fixtureHealthKind.environmentId({ systemId: "s", environmentId: null })).toBeNull();
    expect(fixtureSatelliteKind.environmentId({ satelliteId: "x" })).toBeNull();
    expect(fixtureSatelliteKind.systemId({ satelliteId: "x" })).toBeNull();
  });

  it("dedupes keys independently of property order", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: null } })).toBe(canonicalJson({ a: { c: null, d: 2 }, b: 1 }));
    expect(fixtureHealthKind.dedupeKey({ systemId: "s", environmentId: null })).not.toBe(
      fixtureHealthKind.dedupeKey({ systemId: "s", environmentId: "prod" }),
    );
  });

  it("types key, evidence and gateId from the definition", () => {
    defineProblemKind({ pluginId: "p" }, {
      localId: "typed",
      label: "x",
      description: "x",
      icon: "X",
      key: z.object({ queueId: z.string() }),
      evidence: z.object({ depth: z.number() }),
      gate: { by: "resource", resourceType: fixtureSystemType, rule: fixtureSystemRead },
      // @ts-expect-error the key has no systemId
      gateId: (key) => key.systemId,
      recovery: { defaultMs: 0 },
    });
    const erased = eraseProblemKind(fixtureHealthKind);
    expect(() => erased.parseEvidence({ failingChecks: "nope" })).toThrow();
    expect(erased.parseEvidence({ failingChecks: ["api"] })).toEqual({ failingChecks: ["api"] });
  });
});

describe("problem windows", () => {
  it("derives W = max(1h, 4R) and S = max(30min, 3R)", () => {
    expect(deriveProblemWindows({ recoveryMs: 2 * 60_000 })).toEqual({
      recoveryMs: 120_000,
      flapLookbackMs: 3_600_000,
      stableMs: 1_800_000,
    });
    expect(deriveProblemWindows({ recoveryMs: 30 * 60_000 })).toEqual({
      recoveryMs: 1_800_000,
      flapLookbackMs: 7_200_000,
      stableMs: 5_400_000,
    });
  });

  it("honours a fixed flap lookback", () => {
    expect(deriveProblemWindows({ recoveryMs: 60_000, flapLookbackMs: 600_000 }).flapLookbackMs).toBe(600_000);
  });

  it("clamps the automatic recovery time to 2..30 minutes", () => {
    expect(automaticRecoveryMs({ intervalMs: 10_000 })).toBe(120_000);
    expect(automaticRecoveryMs({ intervalMs: 5 * 60_000 })).toBe(600_000);
    expect(automaticRecoveryMs({ intervalMs: 24 * 3_600_000 })).toBe(1_800_000);
  });
});
