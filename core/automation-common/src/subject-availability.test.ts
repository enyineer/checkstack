import { describe, expect, it } from "bun:test";
import type { ActionInput, ConditionInput } from "./schemas";
import {
  NO_SUBJECT_FOR_FIND_KEY_MESSAGE,
  NO_SUBJECT_SOURCE_MESSAGE,
  placeOutcomeConditions,
  subjectAvailableFor,
  subjectConditionWarnings,
} from "./subject-availability";

const body = { id: "maintenance.maintenance_starts", target: { subject: true as const } };
const cond: ConditionInput = { not: { outcome: body } };
const guard: ActionInput = { condition: cond };
const set: ActionInput = { set_subject: { systems: ["s1"] } };
const def = (actions: ActionInput[], conditions: ConditionInput[] = []) => ({ conditions, actions });

describe("placeOutcomeConditions", () => {
  it("marks each condition with whether a set_subject may have run first", () => {
    const placements = placeOutcomeConditions(
      def(
        [
          guard,
          { parallel: [set, { sequence: [guard] }] },
          { repeat: { count: 2, sequence: [guard, set] } },
          { wait_until: { condition: cond } },
        ],
        [cond],
      ),
    );
    expect(placements.map((p) => [p.path.join("."), p.subjectSetBefore])).toEqual([
      ["conditions.0.not.outcome", false],
      ["actions.0.condition.not.outcome", false],
      // A parallel sibling's set_subject does not count inside another branch.
      ["actions.1.parallel.1.sequence.0.condition.not.outcome", false],
      // After the parallel, a branch's set may have run.
      ["actions.2.repeat.sequence.0.condition.not.outcome", true],
      ["actions.3.wait_until.condition.not.outcome", true],
    ]);
    expect(placements[0]?.body).toBe(body);
  });
});

describe("subjectConditionWarnings", () => {
  it("warns only for subject conditions with no source before them", () => {
    expect(subjectConditionWarnings({ definition: def([guard, set, guard]), provisions: ["none"] })).toEqual([
      { path: ["actions", 0, "condition", "not", "outcome", "target", "subject"], message: NO_SUBJECT_SOURCE_MESSAGE },
    ]);
    expect(subjectConditionWarnings({ definition: def([guard]), provisions: ["none", "one"] })).toEqual([]);
    const fixed: ActionInput = { condition: { outcome: { id: "x.y", target: { systems: ["s1"] } } } };
    expect(subjectConditionWarnings({ definition: def([fixed]), provisions: ["none"] })).toEqual([]);
  });
});

describe("find_artifact key: subject", () => {
  const find: ActionInput = {
    id: "open_issue",
    find_artifact: { type: "integration-jira.issue", key: "subject" },
  };
  it("warns when no trigger and no earlier set_subject gives the run a system", () => {
    expect(subjectConditionWarnings({ definition: def([find]), provisions: ["none"] })).toEqual([
      { path: ["actions", 0, "find_artifact", "key"], message: NO_SUBJECT_FOR_FIND_KEY_MESSAGE },
    ]);
    expect(subjectConditionWarnings({ definition: def([set, find]), provisions: ["none"] })).toEqual([]);
    expect(subjectConditionWarnings({ definition: def([find]), provisions: ["one"] })).toEqual([]);
  });
  it("does not warn for a key template", () => {
    const templated: ActionInput = {
      id: "open_issue",
      find_artifact: { type: "integration-jira.issue", key: "{{ trigger.payload.issueKey }}" },
    };
    expect(subjectConditionWarnings({ definition: def([templated]), provisions: ["none"] })).toEqual([]);
  });
});

describe("subjectAvailableFor", () => {
  it("agrees with the warning for one condition, and never blocks when unsure", () => {
    expect(subjectAvailableFor({ definition: def([set, guard]), provisions: ["none"], body })).toBe(true);
    expect(subjectAvailableFor({ definition: def([guard, set]), provisions: ["none"], body })).toBe(false);
    expect(subjectAvailableFor({ definition: def([guard]), provisions: [undefined], body })).toBe(true);
    // A condition not in the definition (not saved into it yet) is not blocked.
    expect(
      subjectAvailableFor({ definition: def([guard]), provisions: ["none"], body: { ...body } }),
    ).toBe(true);
  });
});
