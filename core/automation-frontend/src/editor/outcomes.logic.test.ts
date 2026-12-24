import { describe, expect, it } from "bun:test";
import {
  ConditionSchema,
  TriggerSchema,
  type PreviewTargetResult,
  type TriggerInfo,
  type TriggerOutcomeInfo,
} from "@checkstack/automation-common";
import {
  allOutcomeDimensions,
  behaviorOptions,
  chunkIds,
  collectTargetIds,
  describeTarget,
  heldForControl,
  dimensionPhrase,
  entityNoun,
  makeOutcomeCondition,
  normalizeTarget,
  offersOutcomeCondition,
  offersOutcomeTrigger,
  previewChipText,
  summarizeOutcomeCondition,
  summarizeOutcomeTrigger,
  supportsAggregateBehavior,
  targetFitsDimensions,
  toggleTargetId,
  usedDimensions,
} from "./outcomes.logic";

const stateOutcome: TriggerOutcomeInfo = {
  domain: "health",
  entityKind: "healthcheck.system_health",
  shape: "state",
  targetDimensions: ["systems", "groups"],
  conditionLabel: "System is unhealthy",
};

const eventOutcome: TriggerOutcomeInfo = {
  domain: "incidents",
  entityKind: "incident",
  noun: "incident",
  shape: "event",
  targetDimensions: ["systems"],
};

const info = (outcome?: TriggerOutcomeInfo): TriggerInfo => ({
  qualifiedId: "x.y",
  displayName: "Y",
  category: "c",
  ownerPluginId: "x",
  payloadSchema: {},
  outcome,
});

describe("registry reading", () => {
  it("offers state outcomes as triggers and, with a label, as conditions", () => {
    expect(offersOutcomeTrigger(info(stateOutcome))).toBe(true);
    expect(offersOutcomeCondition(info(stateOutcome))).toBe(true);
    expect(offersOutcomeCondition(info({ ...stateOutcome, conditionLabel: undefined }))).toBe(
      false,
    );
  });

  it("never offers event outcomes or plain triggers as conditions", () => {
    expect(offersOutcomeCondition(info(eventOutcome))).toBe(false);
    expect(offersOutcomeTrigger(info())).toBe(false);
    expect(offersOutcomeCondition(info())).toBe(false);
  });

  it("collects the union of dimensions in display order", () => {
    expect(
      allOutcomeDimensions([
        info({ ...stateOutcome, targetDimensions: ["teams", "groups"] }),
        info(eventOutcome),
        info(),
      ]),
    ).toEqual(["systems", "groups", "teams"]);
  });
});

describe("behaviors", () => {
  it("offers Each / First / All for state outcomes", () => {
    expect(behaviorOptions(stateOutcome).map((option) => option.label)).toEqual([
      "Each",
      "First",
      "All",
    ]);
    expect(supportsAggregateBehavior(stateOutcome)).toBe(true);
  });

  it("offers only Each for event outcomes and when aggregate support is denied", () => {
    expect(behaviorOptions(eventOutcome).map((option) => option.value)).toEqual(["each"]);
    const noAggregate: TriggerOutcomeInfo = { ...stateOutcome, supportsAggregate: false };
    expect(behaviorOptions(noAggregate).map((option) => option.value)).toEqual(["each"]);
  });

  it("words descriptions with the entity noun", () => {
    expect(entityNoun(stateOutcome)).toBe("system");
    expect(entityNoun(eventOutcome)).toBe("incident");
    // The platform never infers a noun from the entity kind's spelling.
    expect(entityNoun({ ...eventOutcome, noun: undefined })).toBe("system");
    expect(behaviorOptions(stateOutcome)[1]!.description).toContain("the first system");
  });
});

describe("target editing", () => {
  it("adds and removes ids in include and exclude", () => {
    const one = toggleTargetId({ target: undefined, dimension: "groups", id: "g1", mode: "include" });
    expect(one).toEqual({ groups: ["g1"] });
    const excluded = toggleTargetId({ target: one, dimension: "systems", id: "s1", mode: "exclude" });
    expect(excluded).toEqual({ groups: ["g1"], exclude: { systems: ["s1"] } });
    const back = toggleTargetId({ target: excluded, dimension: "systems", id: "s1", mode: "exclude" });
    expect(back).toEqual({ groups: ["g1"] });
    expect(toggleTargetId({ target: back, dimension: "groups", id: "g1", mode: "include" })).toBe(
      undefined,
    );
  });

  it("normalizes away empty lists", () => {
    expect(normalizeTarget({ systems: [], groups: ["g"], exclude: { teams: [] } })).toEqual({
      groups: ["g"],
    });
    expect(normalizeTarget({})).toBeUndefined();
  });

  it("checks dimension coverage over include and exclude", () => {
    const target = { groups: ["g"], exclude: { environments: ["e"] } };
    expect(usedDimensions(target)).toEqual(["groups", "environments"]);
    expect(targetFitsDimensions({ target, dimensions: ["groups"] })).toBe(false);
    expect(
      targetFitsDimensions({ target, dimensions: ["groups", "environments"] }),
    ).toBe(true);
    expect(targetFitsDimensions({ target: undefined, dimensions: [] })).toBe(true);
  });
});

describe("sentences", () => {
  const names = ({ id }: { id: string }) =>
    ({ g1: "payments", prod: "production", s9: "legacy-api" })[id];

  it("describes a target with names when known, counts otherwise", () => {
    expect(
      describeTarget({
        target: { groups: ["g1"], environments: ["prod"], exclude: { systems: ["s9"] } },
        names,
      }),
    ).toBe("group payments in environment production, except system legacy-api");
    expect(describeTarget({ target: { systems: ["a", "b", "c"] }, names })).toBe("3 systems");
    expect(describeTarget({ target: { environments: ["prod"] } })).toBe(
      "every system in 1 environment",
    );
    expect(describeTarget({ target: undefined })).toBe("no target");
  });

  it("summarizes an outcome trigger and condition", () => {
    expect(
      summarizeOutcomeTrigger({
        trigger: {
          event: "x.y",
          target: { groups: ["g1"] },
          behavior: "all",
          filter: "trigger.payload.a == 1",
        },
        label: "System becomes unhealthy",
        names,
      }),
    ).toBe(
      "When group payments: System becomes unhealthy, when all of them match, only when its condition is met",
    );
    expect(
      summarizeOutcomeCondition({
        condition: makeOutcomeCondition({ outcomeId: "x.y", target: { groups: ["g1"] } }),
        label: "System is in maintenance",
        names,
      }),
    ).toBe("Any of group payments: System is in maintenance");
  });

  it("renders the preview chip", () => {
    const result: PreviewTargetResult = {
      available: true,
      systems: [],
      systemCount: 14,
      truncated: false,
      hiddenCount: 2,
      dimensions: [],
      environmentScope: { exclude: [] },
      issues: [],
    };
    expect(previewChipText(result)).toBe("Matches 14 systems · 2 hidden");
    expect(previewChipText({ ...result, systemCount: 1, hiddenCount: 0 })).toBe(
      "Matches 1 system",
    );
    expect(previewChipText({ ...result, available: false })).toBeUndefined();
  });
});

describe("seeds stay schema-valid once a target is picked", () => {
  it("an outcome condition with a target parses", () => {
    expect(
      ConditionSchema.safeParse(
        makeOutcomeCondition({ outcomeId: "x.y", target: { systems: ["s1"] } }),
      ).success,
    ).toBe(true);
  });

  it("an outcome trigger with target and behavior parses", () => {
    expect(
      TriggerSchema.safeParse({ event: "x.y", target: { groups: ["g"] }, behavior: "first" })
        .success,
    ).toBe(true);
  });
});

describe("row names", () => {
  const names = ({ id }: { id: string }) =>
    ({ g1: "Payments", s1: "A", s2: "B", s3: "C" })[id];

  it("names one id, lists the first names of several, counts the unknown", () => {
    expect(dimensionPhrase({ ids: ["g1"], dimension: "groups", names })).toBe("group Payments");
    expect(dimensionPhrase({ ids: ["s1", "s2", "s3"], dimension: "systems", names })).toBe(
      "3 systems: A, B, +1",
    );
    expect(dimensionPhrase({ ids: ["s1", "x"], dimension: "systems", names })).toBe(
      "2 systems: A, +1",
    );
    expect(dimensionPhrase({ ids: ["x", "y"], dimension: "systems", names })).toBe("2 systems");
    expect(dimensionPhrase({ ids: ["g1"], dimension: "groups" })).toBe("1 group");
  });

  it("collects every target id of a definition once, at any depth", () => {
    const ids = collectTargetIds({
      triggers: [
        { event: "a", target: { groups: ["g2", "g1"], exclude: { systems: ["s9"] } } },
        { event: "b" },
      ],
      conditions: [
        { not: { outcome: { id: "x", target: { teams: ["t1"], groups: ["g1"] } } } },
      ],
      actions: [{ condition: { outcome: { id: "y", target: { environments: ["e1"] } } } }],
    });
    expect(ids).toEqual({
      systems: ["s9"],
      groups: ["g1", "g2"],
      environments: ["e1"],
      teams: ["t1"],
    });
  });
});

describe("held-for control", () => {
  it("hides an unsupported for, but keeps a stored one visible and flagged", () => {
    expect(heldForControl({ supportsHeldSince: false, hasValue: false })).toEqual({
      visible: false,
      canEnable: false,
      unsupported: true,
    });
    expect(heldForControl({ supportsHeldSince: false, hasValue: true })).toEqual({
      visible: true,
      canEnable: false,
      unsupported: true,
    });
    expect(heldForControl({ supportsHeldSince: true, hasValue: false }).visible).toBe(true);
    expect(heldForControl({ supportsHeldSince: undefined, hasValue: false }).canEnable).toBe(true);
  });
});

describe("chunkIds", () => {
  it("splits into lookup-sized chunks", () => {
    expect(chunkIds({ ids: ["a", "b", "c"], size: 2 })).toEqual([["a", "b"], ["c"]]);
    expect(chunkIds({ ids: [], size: 200 })).toEqual([]);
  });
});
