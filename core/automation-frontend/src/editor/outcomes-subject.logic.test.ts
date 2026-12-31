/**
 * "This run's system" in the editor: switching it on and off, natural
 * sentences for one or several systems, and when the chip is available.
 */
import { describe, expect, it } from "bun:test";
import type {
  AutomationDefinition,
  OutcomeCondition,
  PreviewTargetResult,
  TriggerInfo,
} from "@checkstack/automation-common";
import {
  describeTarget,
  hasInclude,
  previewChipText,
  setSubjectTarget,
  subjectAvailability,
  subjectConditionSentence,
  summarizeOutcomeCondition,
  toggleTargetId,
  SUBJECT_UNAVAILABLE_REASON,
} from "./outcomes.logic";
import { summarizeAction } from "./item-summary";

const trigger = (qualifiedId: string, providesSubject?: TriggerInfo["providesSubject"]): TriggerInfo => ({
  qualifiedId,
  displayName: qualifiedId,
  category: "c",
  ownerPluginId: "x",
  payloadSchema: {},
  ...(providesSubject ? { providesSubject } : {}),
});

const condition = (outcome: Partial<OutcomeCondition["outcome"]> = {}): OutcomeCondition => ({
  outcome: { id: "maintenance.maintenance_starts", target: { subject: true }, ...outcome },
});

describe("setSubjectTarget", () => {
  it("replaces systems, groups and teams but keeps environments and exclude", () => {
    expect(
      setSubjectTarget({
        target: { groups: ["g"], systems: ["s"], environments: ["e"], exclude: { systems: ["x"] } },
        on: true,
      }),
    ).toEqual({ subject: true, environments: ["e"], exclude: { systems: ["x"] } });
    expect(setSubjectTarget({ target: { subject: true, environments: ["e"] }, on: false })).toEqual({
      environments: ["e"],
    });
    expect(setSubjectTarget({ target: { subject: true }, on: false })).toBeUndefined();
  });

  it("picking a system replaces the subject; an environment keeps it", () => {
    expect(
      toggleTargetId({ target: { subject: true }, dimension: "systems", id: "s1", mode: "include" }),
    ).toEqual({ systems: ["s1"] });
    expect(
      toggleTargetId({ target: { subject: true }, dimension: "environments", id: "e", mode: "include" }),
    ).toEqual({ subject: true, environments: ["e"] });
    expect(
      toggleTargetId({ target: { subject: true }, dimension: "systems", id: "s1", mode: "exclude" }),
    ).toEqual({ subject: true, exclude: { systems: ["s1"] } });
  });

  it("counts as a complete target", () => {
    expect(hasInclude({ subject: true })).toBe(true);
    expect(describeTarget({ target: { subject: true } })).toBe("this run's system");
  });
});

describe("sentences", () => {
  const label = "System is in maintenance";

  it("reads naturally for one system", () => {
    expect(subjectConditionSentence({ condition: condition(), label, provision: "one" })).toBe(
      "This run's system is in maintenance",
    );
    expect(summarizeOutcomeCondition({ condition: condition(), label })).toBe(
      "This run's system is in maintenance",
    );
  });

  it("says any of / all of when a run may be about several systems", () => {
    expect(subjectConditionSentence({ condition: condition(), label, provision: "many" })).toBe(
      "Any of this run's systems is in maintenance",
    );
    expect(
      subjectConditionSentence({ condition: condition({ match: "all" }), label, provision: "many" }),
    ).toBe("All of this run's systems are in maintenance");
  });

  it("names the environment scope, exclusions, for and a non-default ifNoSubject", () => {
    const names = ({ id }: { id: string }) => (id === "e_prod" ? "Production" : undefined);
    expect(
      subjectConditionSentence({
        condition: condition({
          target: { subject: true, environments: ["e_prod"], exclude: { systems: ["s9"] } },
          for: { minutes: 10 },
          ifNoSubject: "stop",
        }),
        label,
        names,
        provision: "one",
      }),
    ).toBe(
      "This run's system in environment Production, except 1 system is in maintenance, if it lasts 10 minutes; stops the run without a system",
    );
    expect(
      subjectConditionSentence({ condition: condition({ ifNoSubject: "pass" }), label, provision: "one" }),
    ).toBe("This run's system is in maintenance, or the run has no system");
  });

  it("the preview chip says it resolves when the automation runs", () => {
    const result: PreviewTargetResult = {
      available: true,
      systems: [],
      systemCount: 0,
      truncated: false,
      hiddenCount: 0,
      dimensions: [],
      environmentScope: { exclude: [] },
      issues: [],
      subject: { resolved: false, summary: "This run's system (resolved when the automation runs)." },
    };
    expect(previewChipText(result)).toBe("Resolved when the automation runs");
  });
});

describe("subjectAvailability (order-aware, shared with the backend warning)", () => {
  const body = { id: "maintenance.maintenance_starts", target: { subject: true as const } };
  const guard = { condition: { not: { outcome: body } } } as AutomationDefinition["actions"][number];
  const set = { set_subject: { systems: ["s1"] } } as AutomationDefinition["actions"][number];
  const definition = (
    event: string,
    actions: AutomationDefinition["actions"] = [],
    conditions: AutomationDefinition["conditions"] = [],
  ): Pick<AutomationDefinition, "triggers" | "conditions" | "actions"> => ({
    triggers: [{ event }],
    conditions,
    actions,
  });
  const none = [trigger("a", "none")];

  it("is available with a trigger that provides one, and plural for many", () => {
    expect(
      subjectAvailability({ definition: definition("a", [guard]), triggers: [trigger("a", "one")], body }),
    ).toEqual({ available: true, cardinality: "one" });
    expect(
      subjectAvailability({ definition: definition("a"), triggers: [trigger("a", "many")] }).cardinality,
    ).toBe("many");
  });

  it("is unavailable, with the reason, when no trigger provides one and nothing sets one first", () => {
    expect(subjectAvailability({ definition: definition("a", [guard]), triggers: none, body })).toEqual({
      available: false,
      cardinality: "one",
      reason: SUBJECT_UNAVAILABLE_REASON,
    });
  });

  it("a set_subject BEFORE the condition makes it available; AFTER does not", () => {
    expect(
      subjectAvailability({ definition: definition("a", [set, guard]), triggers: none, body }).available,
    ).toBe(true);
    expect(
      subjectAvailability({ definition: definition("a", [guard, set]), triggers: none, body }).available,
    ).toBe(false);
    // A top-level condition runs before every step.
    expect(
      subjectAvailability({
        definition: definition("a", [set], [{ not: { outcome: body } }]),
        triggers: none,
        body,
      }).available,
    ).toBe(false);
  });

  it("follows nesting: sequence, choose branches, else", () => {
    const nestedSet = { sequence: [set] } as AutomationDefinition["actions"][number];
    expect(
      subjectAvailability({ definition: definition("a", [nestedSet, guard]), triggers: none, body })
        .available,
    ).toBe(true);
    // Inside the same branch, after the set: available.
    const branchThenGuard = {
      choose: [{ when: "true", sequence: [set, guard] }],
    } as AutomationDefinition["actions"][number];
    expect(
      subjectAvailability({ definition: definition("a", [branchThenGuard]), triggers: none, body })
        .available,
    ).toBe(true);
    // A set in branch 0 does not reach branch 1's when (it never ran then).
    const whenAfterOtherBranch = {
      choose: [
        { when: "true", sequence: [set] },
        { when: { outcome: body }, sequence: [] },
      ],
    } as unknown as AutomationDefinition["actions"][number];
    expect(
      subjectAvailability({ definition: definition("a", [whenAfterOtherBranch]), triggers: none, body })
        .available,
    ).toBe(false);
    // After the choose, a set in any branch (or else) may have run.
    const elseSet = {
      choose: [{ when: "false", sequence: [] }],
      else: [set],
    } as unknown as AutomationDefinition["actions"][number];
    expect(
      subjectAvailability({ definition: definition("a", [elseSet, guard]), triggers: none, body })
        .available,
    ).toBe(true);
  });

  it("a disabled set_subject does not count", () => {
    const disabled = { ...set, enabled: false } as AutomationDefinition["actions"][number];
    expect(
      subjectAvailability({ definition: definition("a", [disabled, guard]), triggers: none, body })
        .available,
    ).toBe(false);
  });

  it("does not block while the registry does not say (loading, older backend)", () => {
    expect(subjectAvailability({ definition: definition("a", [guard]), triggers: [], body }).available).toBe(
      true,
    );
  });
});

describe("set_subject step summary", () => {
  it("summarizes from and systems", () => {
    expect(summarizeAction({ set_subject: { from: "{{ artifacts.mirror.incident }}" } })).toBe(
      "Makes the run about the system of an earlier step",
    );
    expect(summarizeAction({ set_subject: { systems: ["a", "b"], mode: "add" } })).toBe(
      "Makes the run also about 2 systems",
    );
  });
});
