import { describe, expect, it } from "bun:test";
import {
  healthCheckContract,
  PLATFORM_ASSIGNMENT_VALUES,
  type AssignmentDefaults,
  type AssignmentValues,
} from "@checkstack/healthcheck-common";
import {
  mergeRetentionUpdate,
  normalizeAssignmentDefaults,
  planDefaultsPropagation,
  readAssignmentDefaults,
  removeSatelliteFromDefaults,
  resolveAssignmentWrite,
  resolveRetentionWrite,
  type StoredAssignment,
} from "./assignment-inheritance";

const strict = {
  mode: "consecutive" as const,
  degraded: { minFailureCount: 1 },
  unhealthy: { minFailureCount: 3 },
};
const lenient = {
  mode: "consecutive" as const,
  degraded: { minFailureCount: 4 },
  unhealthy: { minFailureCount: 8 },
};
const shortRetention = { rawRetentionDays: 3, hourlyRetentionDays: 14, dailyRetentionDays: 90 };
const longRetention = { rawRetentionDays: 14, hourlyRetentionDays: 60, dailyRetentionDays: 730 };

const defaults: AssignmentDefaults = {
  stateThresholds: strict,
  recoverySeconds: 300,
  satelliteIds: ["sat-eu"],
  includeLocal: false,
  notificationPolicy: { suppressDeEscalations: true },
  retentionConfig: shortRetention,
};

function stored(
  values: Partial<AssignmentValues>,
  inheritedFields: StoredAssignment["inheritedFields"],
): StoredAssignment {
  return { values: { ...PLATFORM_ASSIGNMENT_VALUES, ...values }, inheritedFields };
}

describe("resolveAssignmentWrite", () => {
  it("a new assignment with no settings inherits everything from the defaults", () => {
    const result = resolveAssignmentWrite({
      existing: undefined,
      body: {},
      inherit: undefined,
      defaults,
    });
    expect(result.inheritedFields).toEqual([
      "thresholds",
      "recovery",
      "locations",
      "environments",
      "notifications",
      "retention",
    ]);
    expect(result.values).toEqual({
      stateThresholds: strict,
      recoverySeconds: 300,
      includeLocal: false,
      satelliteIds: ["sat-eu"],
      environmentIds: null,
      notificationPolicy: { suppressDeEscalations: true },
      retentionConfig: shortRetention,
    });
  });

  it("naming only includeLocal stops inheriting the locations and keeps the satellites", () => {
    for (const existing of [undefined, stored({ satelliteIds: ["sat-eu"], includeLocal: true }, ["locations"])]) {
      const result = resolveAssignmentWrite({
        existing,
        body: { includeLocal: false },
        inherit: undefined,
        defaults,
      });
      expect(result.inheritedFields).not.toContain("locations");
      expect(result.values.includeLocal).toBe(false);
      expect(result.values.satelliteIds).toEqual(["sat-eu"]);
    }
  });

  it("a value sent for a setting is an override, the rest inherit", () => {
    const result = resolveAssignmentWrite({
      existing: undefined,
      body: { stateThresholds: lenient, environmentIds: ["env-prod"] },
      inherit: undefined,
      defaults,
    });
    expect(result.inheritedFields).toEqual(["recovery", "locations", "notifications", "retention"]);
    expect(result.values.stateThresholds).toEqual(lenient);
    expect(result.values.environmentIds).toEqual(["env-prod"]);
    expect(result.values.recoverySeconds).toBe(300);
  });

  it("without check defaults behaves exactly as before (platform values)", () => {
    const result = resolveAssignmentWrite({
      existing: undefined,
      body: { includeLocal: true },
      inherit: undefined,
      defaults: undefined,
    });
    expect(result.values).toEqual(PLATFORM_ASSIGNMENT_VALUES);
  });

  it("an explicit inherit list wins, and values sent for inherited settings are ignored", () => {
    const result = resolveAssignmentWrite({
      existing: undefined,
      body: { stateThresholds: lenient, recoverySeconds: 900 },
      inherit: ["thresholds"],
      defaults,
    });
    expect(result.inheritedFields).toEqual(["thresholds"]);
    expect(result.values.stateThresholds).toEqual(strict);
    expect(result.values.recoverySeconds).toBe(900);
    // Not inherited and not sent: today's insert semantics (platform values).
    expect(result.values.satelliteIds).toBeNull();
    expect(result.values.includeLocal).toBe(true);
    expect(result.values.retentionConfig).toBeNull();
  });

  it("an update keeps what the row inherited minus what it names, and keeps overrides it omits", () => {
    const existing = stored(
      {
        stateThresholds: lenient,
        recoverySeconds: 300,
        retentionConfig: longRetention,
        notificationPolicy: { suppressDeEscalations: false },
      },
      ["recovery"],
    );
    const result = resolveAssignmentWrite({
      existing,
      body: { satelliteIds: ["sat-us"], includeLocal: true },
      inherit: undefined,
      defaults,
    });
    expect(result.inheritedFields).toEqual(["recovery"]);
    // Overrides the call omits keep their stored values (as before).
    expect(result.values.stateThresholds).toEqual(lenient);
    expect(result.values.retentionConfig).toEqual(longRetention);
    expect(result.values.notificationPolicy).toEqual({ suppressDeEscalations: false });
    expect(result.values.satelliteIds).toEqual(["sat-us"]);
    expect(result.values.recoverySeconds).toBe(300);
  });

  it("an update can return a setting to the defaults with inherit", () => {
    const result = resolveAssignmentWrite({
      existing: stored({ stateThresholds: lenient }, []),
      body: {},
      inherit: ["thresholds"],
      defaults,
    });
    expect(result.values.stateThresholds).toEqual(strict);
  });

  it("recovery null is an explicit Automatic override", () => {
    const result = resolveAssignmentWrite({
      existing: undefined,
      body: { recoverySeconds: null },
      inherit: undefined,
      defaults,
    });
    expect(result.inheritedFields).not.toContain("recovery");
    expect(result.values.recoverySeconds).toBeNull();
  });
});

describe("resolveRetentionWrite", () => {
  it("a value overrides and stops inheriting", () => {
    const result = resolveRetentionWrite({
      existing: stored({ retentionConfig: shortRetention }, ["thresholds", "retention"]),
      retentionConfig: longRetention,
      defaults,
    });
    expect(result.inheritedFields).toEqual(["thresholds"]);
    expect(result.values.retentionConfig).toEqual(longRetention);
  });

  it("null returns to the check's default retention", () => {
    const result = resolveRetentionWrite({
      existing: stored({ retentionConfig: longRetention }, ["recovery"]),
      retentionConfig: null,
      defaults,
    });
    expect(result.inheritedFields).toEqual(["recovery", "retention"]);
    expect(result.values.retentionConfig).toEqual(shortRetention);
  });

  it("null without check defaults is the platform default (null)", () => {
    const result = resolveRetentionWrite({
      existing: stored({ retentionConfig: longRetention }, []),
      retentionConfig: null,
      defaults: undefined,
    });
    expect(result.values.retentionConfig).toBeNull();
    expect(result.inheritedFields).toEqual(["retention"]);
  });
});

describe("planDefaultsPropagation", () => {
  const inheriting = {
    systemId: "sys-inherit",
    enabled: true,
    ...stored({}, ["thresholds", "retention"]),
  };
  const overriding = {
    systemId: "sys-override",
    enabled: true,
    ...stored({ stateThresholds: lenient, retentionConfig: longRetention }, []),
  };
  const partly = {
    systemId: "sys-partly",
    enabled: false,
    ...stored({ stateThresholds: lenient }, ["retention"]),
  };

  it("rewrites only the rows that inherit a changed setting", () => {
    const rewrites = planDefaultsPropagation({
      previous: undefined,
      next: { stateThresholds: strict },
      assignments: [inheriting, overriding, partly],
    });
    expect(rewrites).toEqual([
      {
        systemId: "sys-inherit",
        enabled: true,
        values: { ...PLATFORM_ASSIGNMENT_VALUES, stateThresholds: strict },
        changedFields: ["thresholds"],
      },
    ]);
  });

  it("a retention default reaches every row inheriting retention, with its enabled flag", () => {
    const rewrites = planDefaultsPropagation({
      previous: undefined,
      next: { retentionConfig: shortRetention },
      assignments: [inheriting, overriding, partly],
    });
    expect(rewrites.map((r) => [r.systemId, r.enabled, r.changedFields])).toEqual([
      ["sys-inherit", true, ["retention"]],
      ["sys-partly", false, ["retention"]],
    ]);
    expect(rewrites[1]?.values.stateThresholds).toEqual(lenient);
  });

  it("does nothing when the effective defaults did not change", () => {
    expect(
      planDefaultsPropagation({
        previous: undefined,
        next: {},
        assignments: [inheriting, overriding],
      }),
    ).toEqual([]);
    expect(
      planDefaultsPropagation({
        previous: { satelliteIds: [] },
        next: undefined,
        assignments: [inheriting],
      }),
    ).toEqual([]);
  });

  it("clearing the defaults returns inheriting rows to the platform values", () => {
    const rewrites = planDefaultsPropagation({
      previous: { stateThresholds: strict },
      next: undefined,
      assignments: [{ ...inheriting, values: { ...inheriting.values, stateThresholds: strict } }],
    });
    expect(rewrites[0]?.values.stateThresholds).toBeNull();
    expect(rewrites[0]?.changedFields).toEqual(["thresholds"]);
  });
});

describe("readAssignmentDefaults / normalizeAssignmentDefaults", () => {
  it("reads leniently: garbage and empty objects are no defaults", () => {
    expect(readAssignmentDefaults(null)).toBeUndefined();
    expect(readAssignmentDefaults({})).toBeUndefined();
    expect(readAssignmentDefaults({ recoverySeconds: "soon" })).toBeUndefined();
    expect(readAssignmentDefaults({ recoverySeconds: 120 })).toEqual({ recoverySeconds: 120 });
  });

  it("drops absent keys", () => {
    expect(normalizeAssignmentDefaults({ recoverySeconds: undefined })).toBeUndefined();
    expect(normalizeAssignmentDefaults({ includeLocal: false, satelliteIds: undefined })).toEqual({
      includeLocal: false,
    });
  });
});

describe("removeSatelliteFromDefaults", () => {
  it("is false when the defaults do not name the satellite", () => {
    expect(removeSatelliteFromDefaults({ defaults: undefined, satelliteId: "s1" })).toBe(false);
    expect(
      removeSatelliteFromDefaults({ defaults: { satelliteIds: ["s2"] }, satelliteId: "s1" }),
    ).toBe(false);
  });

  it("removes the satellite and keeps the rest", () => {
    expect(
      removeSatelliteFromDefaults({
        defaults: { satelliteIds: ["s1", "s2"], recoverySeconds: 300 },
        satelliteId: "s1",
      }),
    ).toEqual({ satelliteIds: ["s2"], recoverySeconds: 300 });
  });

  it("drops the key with the last satellite, and the defaults when nothing is left", () => {
    expect(
      removeSatelliteFromDefaults({
        defaults: { satelliteIds: ["s1"], recoverySeconds: 300 },
        satelliteId: "s1",
      }),
    ).toEqual({ recoverySeconds: 300 });
    expect(
      removeSatelliteFromDefaults({ defaults: { satelliteIds: ["s1"] }, satelliteId: "s1" }),
    ).toBeUndefined();
  });
});

describe("updates through the contract input keep what they leave out", () => {
  it("an associate call that names an empty notification policy keeps the stored one", () => {
    const input = healthCheckContract.associateSystem["~orpc"].inputSchema!.parse({
      systemId: "11111111-1111-4111-8111-111111111111",
      body: { configurationId: "22222222-2222-4222-8222-222222222222", notificationPolicy: {} },
    }) as { body: Parameters<typeof resolveAssignmentWrite>[0]["body"] };
    const existing: StoredAssignment = {
      values: {
        ...PLATFORM_ASSIGNMENT_VALUES,
        notificationPolicy: { suppressDeEscalations: true },
      },
      inheritedFields: [],
    };
    const next = resolveAssignmentWrite({
      existing,
      body: input.body,
      inherit: undefined,
      defaults: undefined,
    });
    expect(next.values.notificationPolicy).toEqual({ suppressDeEscalations: true });
  });

  it("a retention update naming one period keeps the other two", () => {
    const input = healthCheckContract.updateRetentionConfig["~orpc"].inputSchema!.parse({
      systemId: "11111111-1111-4111-8111-111111111111",
      configurationId: "22222222-2222-4222-8222-222222222222",
      retentionConfig: { rawRetentionDays: 3 },
    }) as { retentionConfig: Parameters<typeof mergeRetentionUpdate>[0]["update"] };
    expect(mergeRetentionUpdate({ current: longRetention, update: input.retentionConfig })).toEqual({
      ...longRetention,
      rawRetentionDays: 3,
    });
  });
});
