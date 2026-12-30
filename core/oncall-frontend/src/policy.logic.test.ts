import { describe, expect, test } from "bun:test";
import type { EscalationPolicy } from "@checkstack/oncall-common";
import {
  chainDurationMinutes,
  derivePolicyErrors,
  describeChain,
  kindChoices,
  draftFromPolicy,
  isPolicyDraftDirty,
  levelInputsFromDraft,
  newLevelDraft,
  newPolicyDraft,
  policyIssues,
  stepStart,
} from "./policy.logic";

describe("policy drafts", () => {
  test("a new draft is blocked on its name and on a step without targets", () => {
    const draft = newPolicyDraft();
    const messages = policyIssues({
      errors: derivePolicyErrors({ draft }),
      draft,
    }).map((i) => i.message);
    expect(messages).toEqual([
      "Enter a name.",
      "Step 1 needs somebody to alert: a schedule, a person or a team.",
    ]);
  });

  test("a complete draft has no blockers", () => {
    const draft = newPolicyDraft();
    draft.name = "Default";
    draft.levels[0]!.targets = [{ kind: "schedule", id: "s1" }];
    expect(
      policyIssues({ errors: derivePolicyErrors({ draft }), draft }),
    ).toEqual([]);
  });

  test("a step with the same target twice or a bad wait blocks", () => {
    const draft = newPolicyDraft();
    draft.name = "x";
    draft.levels[0]!.targets = [
      { kind: "user", id: "u" },
      { kind: "user", id: "u" },
    ];
    expect(derivePolicyErrors({ draft }).level[draft.levels[0]!.key]).toContain(
      "twice",
    );
    draft.levels[0]!.targets = [{ kind: "user", id: "u" }];
    draft.levels[0]!.timeoutMinutes = 0;
    expect(derivePolicyErrors({ draft }).level[draft.levels[0]!.key]).toContain(
      "1 to 1440",
    );
  });

  test("no steps is a blocker", () => {
    const draft = { ...newPolicyDraft(), name: "x", levels: [] };
    expect(derivePolicyErrors({ draft }).levels).toBeDefined();
  });

  test("round trip through a saved policy", () => {
    const policy: EscalationPolicy = {
      id: "p",
      name: "Default",
      description: "d",
      repeatCount: 1,
      minSeverity: "info" as const,
      problemKindIds: null,
      createdAt: new Date(0),
      updatedAt: new Date(0),
      levels: [
        {
          id: "l2",
          position: 1,
          timeoutMinutes: 30,
          callFlowId: "flow",
          targets: [{ kind: "team", id: "t" }],
        },
        {
          id: "l1",
          position: 0,
          timeoutMinutes: 10,
          callFlowId: null,
          targets: [{ kind: "schedule", id: "s" }],
        },
      ],
    };
    const draft = draftFromPolicy({ policy });
    expect(draft.levels.map((l) => l.timeoutMinutes)).toEqual([10, 30]);
    expect(levelInputsFromDraft({ draft })[1]).toEqual({
      timeoutMinutes: 30,
      targets: [{ kind: "team", id: "t" }],
      callFlowId: "flow",
    });
    const baseline = draftFromPolicy({ policy });
    expect(isPolicyDraftDirty({ draft, baseline })).toBe(false);
    draft.levels.push(newLevelDraft());
    expect(isPolicyDraftDirty({ draft, baseline })).toBe(true);
  });

  test("each step says when it starts, counted from the first alert (GH-65)", () => {
    const draft = newPolicyDraft();
    draft.levels = [5, 10, 15].map((timeoutMinutes) => ({
      ...newLevelDraft(),
      timeoutMinutes,
    }));
    expect(draft.levels.map((_, index) => stepStart({ draft, index }))).toEqual([
      "At once",
      "5 min later",
      "15 min later",
    ]);
  });

  test("chain duration counts every repeat", () => {
    const draft = newPolicyDraft();
    draft.levels = [
      { ...newLevelDraft(), timeoutMinutes: 10 },
      { ...newLevelDraft(), timeoutMinutes: 20 },
    ];
    draft.repeatCount = 2;
    expect(chainDurationMinutes({ draft })).toBe(90);
    expect(describeChain({ draft })).toBe(
      "2 steps, repeated 2 times, ends after 1 h 30 min without an answer",
    );
  });
});

describe("which problems alert", () => {
  test("is every problem for a new policy", () => {
    expect(newPolicyDraft()).toMatchObject({
      minSeverity: "info",
      problemKindIds: null,
    });
  });

  test("needs a kind when only some alert", () => {
    const draft = { ...newPolicyDraft(), problemKindIds: [] };
    expect(derivePolicyErrors({ draft }).kinds).toBe(
      "Pick at least one kind, or alert for all kinds.",
    );
    expect(
      policyIssues({ errors: derivePolicyErrors({ draft }), draft }).some(
        (issue) => issue.section === "alerts",
      ),
    ).toBe(true);
  });

  test("names a kind whose plugin is gone without its id, and keeps it", () => {
    const choices = kindChoices({
      installed: [{ kindId: "slo.breach", label: "SLO breached" }],
      selected: ["gone.kind"],
    });
    expect(choices).toEqual([
      { kindId: "slo.breach", label: "SLO breached", installed: true },
      {
        kindId: "gone.kind",
        label: "Unknown kind (its plugin is not installed)",
        installed: false,
      },
    ]);
  });
});
