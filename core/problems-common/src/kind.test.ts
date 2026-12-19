import { migrationChain, Versioned } from "@checkstack/common";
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
      defineProblemKind({
        plugin: { pluginId: "p" },
        localId: "a.b",
        label: "x",
        description: "x",
        icon: "X",
        key: new Versioned({ version: 1, schema: z.object({ id: z.string() }) }),
        evidence: new Versioned({ version: 1, schema: z.object({}) }),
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
    defineProblemKind({
      plugin: { pluginId: "p" },
      localId: "typed",
      label: "x",
      description: "x",
      icon: "X",
      key: new Versioned({ version: 1, schema: z.object({ queueId: z.string() }) }),
      evidence: new Versioned({ version: 1, schema: z.object({ depth: z.number() }) }),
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

describe("problem kind versioned key and evidence", () => {
  it("GUARD: the default dedupe key is the canonical JSON of the key, byte for byte (stored rows keep matching)", () => {
    // These strings are what rows written before key versioning hold in
    // `problems.dedupe_key`. If this test fails, every open problem of the kind
    // would be orphaned and reopened as a duplicate.
    expect(fixtureHealthKind.dedupeKey({ systemId: "sys-1", environmentId: null })).toBe(
      '{"environmentId":null,"systemId":"sys-1"}',
    );
    expect(fixtureSatelliteKind.dedupeKey({ satelliteId: "sat-1" })).toBe('{"satelliteId":"sat-1"}');
  });

  const v2Key = new Versioned({
    version: 2,
    schema: z.object({ queueId: z.string(), region: z.string() }),
    migrations: migrationChain<{ queueId: string }>().step({
      fromVersion: 1,
      toVersion: 2,
      description: "add region",
      migrate: ({ queueId }) => ({ queueId, region: "eu" }),
    }),
  });
  const evolved = defineProblemKind({
    plugin: { pluginId: "p" },
    localId: "evolved",
    label: "x",
    description: "x",
    icon: "X",
    key: v2Key,
    evidence: new Versioned({ version: 1, schema: z.object({}) }),
    // The v1 key was `{ queueId }`: the dedupe key keeps that shape.
    dedupeKey: (key) => canonicalJson({ queueId: key.queueId }),
    gate: { by: "resource", resourceType: fixtureSystemType, rule: fixtureSystemRead },
    gateId: (key) => key.queueId,
    recovery: { defaultMs: 0 },
  });

  it("a dedupeKey override keeps the dedupe key stable when the key shape evolves", () => {
    expect(evolved.dedupeKey({ queueId: "q1", region: "us" })).toBe(
      canonicalJson({ queueId: "q1" }),
    );
  });

  it("migrates a stored key written at an older version when it is read back", async () => {
    const erased = eraseProblemKind(evolved);
    expect(erased.keyVersion).toBe(2);
    expect(await erased.readKey({ version: 1, data: { queueId: "q1" } })).toEqual({
      queueId: "q1",
      region: "eu",
    });
    // The current-version parse (used for fresh reports) does not migrate.
    expect(() => erased.parseKey({ queueId: "q1" })).toThrow();
  });
});
