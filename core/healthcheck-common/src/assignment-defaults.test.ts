import { describe, expect, it } from "bun:test";
import type { z } from "zod";
import { HealthCheckConfigurationSchema, type HealthCheckConfiguration } from "./index";
import {
  AssignmentDefaultsSchema,
  INHERITABLE_ASSIGNMENT_FIELDS,
  PLATFORM_ASSIGNMENT_VALUES,
  applyInheritedValues,
  providedFields,
  readInheritedFields,
  resolveInheritedFields,
  valuesFromDefaults,
  type AssignmentValues,
} from "./assignment-defaults";

const window = {
  mode: "window" as const,
  windowSize: 10,
  degraded: { minFailureCount: 3 },
  unhealthy: { minFailureCount: 7 },
};

const overridden: AssignmentValues = {
  stateThresholds: {
    mode: "consecutive",
    degraded: { minFailureCount: 1 },
    unhealthy: { minFailureCount: 2 },
  },
  recoverySeconds: 600,
  includeLocal: false,
  satelliteIds: ["sat-a"],
  environmentIds: [],
  notificationPolicy: { suppressDeEscalations: true },
  retentionConfig: { rawRetentionDays: 3, hourlyRetentionDays: 14, dailyRetentionDays: 90 },
};

describe("valuesFromDefaults", () => {
  it("is the platform default for absent defaults", () => {
    expect(valuesFromDefaults(undefined)).toEqual(PLATFORM_ASSIGNMENT_VALUES);
    expect(valuesFromDefaults(null)).toEqual(PLATFORM_ASSIGNMENT_VALUES);
    expect(valuesFromDefaults({})).toEqual(PLATFORM_ASSIGNMENT_VALUES);
  });

  it("maps every default to its effective column value", () => {
    expect(
      valuesFromDefaults({
        stateThresholds: window,
        recoverySeconds: 120,
        includeLocal: false,
        satelliteIds: ["sat-a"],
        environmentIds: ["env-1"],
        notificationPolicy: { suppressDeEscalations: true },
        retentionConfig: overridden.retentionConfig ?? undefined,
      }),
    ).toEqual({
      stateThresholds: window,
      recoverySeconds: 120,
      includeLocal: false,
      satelliteIds: ["sat-a"],
      environmentIds: ["env-1"],
      notificationPolicy: { suppressDeEscalations: true },
      retentionConfig: overridden.retentionConfig,
    });
  });

  it("stores no satellites as null and keeps the environment opt-out ([])", () => {
    expect(valuesFromDefaults({ satelliteIds: [] }).satelliteIds).toBeNull();
    expect(valuesFromDefaults({ environmentIds: [] }).environmentIds).toEqual([]);
    expect(valuesFromDefaults({ environmentIds: null }).environmentIds).toBeNull();
  });
});

describe("applyInheritedValues", () => {
  it("takes the defaults for inherited settings and keeps the overrides", () => {
    const result = applyInheritedValues({
      current: overridden,
      defaults: { stateThresholds: window, recoverySeconds: 120 },
      inherited: ["thresholds", "locations"],
    });
    expect(result.stateThresholds).toEqual(window);
    // locations inherit: back to the core only, no satellites
    expect(result.includeLocal).toBe(true);
    expect(result.satelliteIds).toBeNull();
    // not inherited: unchanged
    expect(result.recoverySeconds).toBe(600);
    expect(result.environmentIds).toEqual([]);
    expect(result.notificationPolicy).toEqual({ suppressDeEscalations: true });
    expect(result.retentionConfig).toEqual(overridden.retentionConfig);
  });

  it("changes nothing when nothing is inherited", () => {
    expect(
      applyInheritedValues({ current: overridden, defaults: { recoverySeconds: 60 }, inherited: [] }),
    ).toEqual(overridden);
  });
});

describe("providedFields", () => {
  it("counts a defined value (null included) as an explicit override", () => {
    expect([...providedFields({ recoverySeconds: null, environmentIds: null })]).toEqual([
      "recovery",
      "environments",
    ]);
    expect(providedFields({}).size).toBe(0);
    expect([...providedFields({ satelliteIds: [] })]).toEqual(["locations"]);
  });
});

describe("resolveInheritedFields", () => {
  it("uses an explicit inherit list as is, in canonical order", () => {
    expect(
      resolveInheritedFields({
        inherit: ["retention", "thresholds"],
        provided: new Set(["thresholds"]),
        existing: [],
      }),
    ).toEqual(["thresholds", "retention"]);
  });

  it("a new assignment inherits everything it does not name", () => {
    expect(
      resolveInheritedFields({
        inherit: undefined,
        provided: new Set(["thresholds", "environments"]),
        existing: undefined,
      }),
    ).toEqual(["recovery", "locations", "notifications", "retention"]);
  });

  it("an existing assignment keeps its list minus what the write names", () => {
    expect(
      resolveInheritedFields({
        inherit: undefined,
        provided: new Set(["recovery"]),
        existing: ["recovery", "retention"],
      }),
    ).toEqual(["retention"]);
  });
});

describe("readInheritedFields", () => {
  it("drops unknown entries and non-arrays", () => {
    expect(readInheritedFields(["retention", "bogus", "thresholds"])).toEqual([
      "thresholds",
      "retention",
    ]);
    expect(readInheritedFields(null)).toEqual([]);
    expect(readInheritedFields("thresholds")).toEqual([]);
    expect(readInheritedFields([...INHERITABLE_ASSIGNMENT_FIELDS])).toEqual([
      ...INHERITABLE_ASSIGNMENT_FIELDS,
    ]);
  });
});

describe("AssignmentDefaultsSchema", () => {
  it("accepts an empty object (platform defaults) and fills threshold defaults", () => {
    expect(AssignmentDefaultsSchema.parse({})).toEqual({});
    const parsed = AssignmentDefaultsSchema.parse({
      stateThresholds: { mode: "consecutive", degraded: {}, unhealthy: {} },
    });
    expect(parsed.stateThresholds).toEqual({
      mode: "consecutive",
      degraded: { minFailureCount: 2 },
      unhealthy: { minFailureCount: 5 },
    });
  });

  it("rejects an out-of-range recovery time", () => {
    expect(AssignmentDefaultsSchema.safeParse({ recoverySeconds: 5 }).success).toBe(false);
  });
});

describe("HealthCheckConfiguration type", () => {
  it("is inferred from HealthCheckConfigurationSchema (no hand-written twin)", () => {
    // A hand-written interface once shadowed the inferred type in the package
    // index, silently hiding `assignmentDefaults` from every consumer. The two
    // must be mutually assignable.
    type Inferred = z.infer<typeof HealthCheckConfigurationSchema>;
    const sameShape: [Inferred, HealthCheckConfiguration] extends [HealthCheckConfiguration, Inferred]
      ? true
      : false = true;
    const withDefaults: HealthCheckConfiguration["assignmentDefaults"] = { recoverySeconds: 60 };
    expect(sameShape).toBe(true);
    expect(withDefaults?.recoverySeconds).toBe(60);
  });
});
