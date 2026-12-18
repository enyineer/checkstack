import { describe, expect, it } from "bun:test";
import {
  ConditionSchema,
  TriggerInfoSchema,
  TriggerSchema,
} from "./schemas";
import {
  PreviewTargetInputSchema,
  SearchTargetOptionsInputSchema,
  TARGET_IDS_MAX,
  TargetSchema,
  hasAnyTargetId,
  selectionDimensions,
  selectionIds,
} from "./target-schema";

describe("TargetSchema", () => {
  it("accepts a target with one include dimension", () => {
    expect(TargetSchema.safeParse({ groups: ["grp_a"] }).success).toBe(true);
    expect(TargetSchema.safeParse({ environments: ["env_prod"] }).success).toBe(
      true,
    );
  });

  it("accepts includes with exclusions", () => {
    const parsed = TargetSchema.safeParse({
      groups: ["grp_payments"],
      environments: ["env_prod"],
      exclude: { systems: ["sys_legacy"], environments: ["env_dr"] },
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects an empty target and an exclude-only target", () => {
    expect(TargetSchema.safeParse({}).success).toBe(false);
    expect(TargetSchema.safeParse({ systems: [] }).success).toBe(false);
    expect(
      TargetSchema.safeParse({ exclude: { systems: ["sys_a"] } }).success,
    ).toBe(false);
  });

  it(`rejects more than ${TARGET_IDS_MAX} ids in one dimension`, () => {
    const ids = Array.from({ length: TARGET_IDS_MAX + 1 }, (_, i) => `s${i}`);
    expect(TargetSchema.safeParse({ systems: ids }).success).toBe(false);
    expect(
      TargetSchema.safeParse({ systems: ids.slice(0, TARGET_IDS_MAX) }).success,
    ).toBe(true);
  });

  it("rejects empty ids and unknown dimension values", () => {
    expect(TargetSchema.safeParse({ systems: [""] }).success).toBe(false);
  });

  it("hasAnyTargetId ignores empty lists", () => {
    expect(hasAnyTargetId(undefined)).toBe(false);
    expect(hasAnyTargetId({ systems: [], teams: [] })).toBe(false);
    expect(hasAnyTargetId({ teams: ["t"] })).toBe(true);
  });
});

describe("TriggerSchema target / behavior", () => {
  it("accepts an optional target and behavior", () => {
    const parsed = TriggerSchema.safeParse({
      event: "healthcheck.system_becomes_unhealthy",
      target: { groups: ["grp_payments"] },
      behavior: "first",
    });
    expect(parsed.success).toBe(true);
  });

  it("stays valid without them (existing definitions)", () => {
    expect(TriggerSchema.safeParse({ event: "time.cron" }).success).toBe(true);
  });

  it("rejects an unknown behavior", () => {
    expect(
      TriggerSchema.safeParse({ event: "x.y", behavior: "most" }).success,
    ).toBe(false);
  });
});

describe("ConditionSchema outcome variant", () => {
  it("parses an outcome condition and defaults match to any", () => {
    const parsed = ConditionSchema.safeParse({
      outcome: {
        id: "maintenance.system_in_maintenance",
        target: { groups: ["grp_payments"] },
      },
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual({
      outcome: {
        id: "maintenance.system_in_maintenance",
        target: { groups: ["grp_payments"] },
        match: "any",
      },
    });
  });

  it("nests under not / and", () => {
    const parsed = ConditionSchema.safeParse({
      and: [
        {
          not: {
            outcome: {
              id: "maintenance.system_in_maintenance",
              target: { systems: ["s1"] },
              match: "all",
              for: { minutes: 5 },
            },
          },
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects an outcome condition without a target", () => {
    expect(
      ConditionSchema.safeParse({ outcome: { id: "a.b" } }).success,
    ).toBe(false);
  });
});

describe("TriggerInfoSchema outcome descriptor", () => {
  it("accepts an optional outcome descriptor", () => {
    const parsed = TriggerInfoSchema.safeParse({
      qualifiedId: "healthcheck.system_becomes_unhealthy",
      displayName: "System becomes unhealthy",
      ownerPluginId: "healthcheck",
      payloadSchema: {},
      outcome: {
        domain: "health",
        entityKind: "health",
        shape: "state",
        targetDimensions: ["systems", "groups"],
        conditionLabel: "System is unhealthy",
      },
    });
    expect(parsed.success).toBe(true);
  });
});

describe("discovery inputs", () => {
  it("defaults query and limit for searchTargetOptions", () => {
    expect(
      SearchTargetOptionsInputSchema.parse({ dimension: "groups" }),
    ).toEqual({ dimension: "groups", query: "", limit: 20 });
  });

  it("caps the search limit", () => {
    expect(
      SearchTargetOptionsInputSchema.safeParse({
        dimension: "groups",
        limit: 500,
      }).success,
    ).toBe(false);
  });

  it("requires a valid target for previewTarget", () => {
    expect(PreviewTargetInputSchema.safeParse({ target: {} }).success).toBe(
      false,
    );
    expect(
      PreviewTargetInputSchema.safeParse({
        target: { teams: ["t1"] },
        outcomeId: "healthcheck.system_becomes_unhealthy",
      }).success,
    ).toBe(true);
  });
});

describe("plugin-contributed target dimensions", () => {
  const target = { extra: { "oncall.schedules": ["sch-1", "sch-2"] } };

  it("accepts ids of a contributed dimension under extra", () => {
    expect(TargetSchema.safeParse(target).success).toBe(true);
    expect(hasAnyTargetId(target)).toBe(true);
  });

  it("reads ids and dimensions uniformly across built-in and contributed ones", () => {
    const mixed = { groups: ["g1"], extra: { "oncall.schedules": ["sch-1"] } };
    expect(selectionDimensions(mixed)).toEqual(["groups", "oncall.schedules"]);
    expect(selectionIds({ selection: mixed, dimension: "groups" })).toEqual(["g1"]);
    expect(selectionIds({ selection: mixed, dimension: "oncall.schedules" })).toEqual(["sch-1"]);
    expect(selectionIds({ selection: mixed, dimension: "teams" })).toEqual([]);
  });

  it("does not let this run's system mix with a contributed dimension", () => {
    expect(TargetSchema.safeParse({ subject: true, ...target }).success).toBe(false);
    expect(TargetSchema.safeParse({ subject: true, environments: ["e1"] }).success).toBe(true);
  });

  it("an empty extra list selects nothing", () => {
    expect(hasAnyTargetId({ extra: { "oncall.schedules": [] } })).toBe(false);
  });
});
