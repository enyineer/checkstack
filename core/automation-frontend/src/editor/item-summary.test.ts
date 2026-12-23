import { describe, it, expect } from "bun:test";
import type {
  ActionInput,
  ConditionInput,
} from "@checkstack/automation-common";
import {
  withArtifactReference,
  summarizeAction,
  summarizeCondition,
  summarizeTrigger,
} from "./item-summary";

describe("summarizeTrigger", () => {
  it("never shows the plugin-defined event id (it is the title's display name)", () => {
    expect(summarizeTrigger({ event: "incident.created" })).toBeUndefined();
    expect(
      summarizeTrigger({ id: "automation_interval", event: "automation.interval" }),
    ).toBe("named \"automation_interval\"");
  });

  it("appends the filter and dwell hints", () => {
    expect(
      summarizeTrigger({
        event: "incident.created",
        filter: "{{ trigger.payload.sev == 'high' }}",
        for: { minutes: 5 },
      }),
    ).toBe("with a condition · after a wait");
  });

  it("appends the windowed-count rate hint", () => {
    expect(
      summarizeTrigger({
        event: "healthcheck.check_failed",
        window: { count: 3, minutes: 60, refire: "once" },
      }),
    ).toBe("3 times within 60 min");
  });

  it("includes the partition expression in the rate hint when set", () => {
    expect(
      summarizeTrigger({
        event: "healthcheck.check_failed",
        window: {
          count: 3,
          minutes: 60,
          refire: "once",
          partitionBy: "trigger.payload.severity",
        },
      }),
    ).toBe("3 times within 60 min, counted per value");
  });

  it("returns undefined for an event-less trigger", () => {
    expect(summarizeTrigger({ event: "" })).toBeUndefined();
  });
});

describe("summarizeAction", () => {
  it("uses the local name for a provider action", () => {
    const action: ActionInput = {
      action: "integration-jira.create_issue",
      config: {},
      enabled: true,
      continue_on_error: false,
    };
    expect(summarizeAction(action)).toBe("create_issue");
  });

  it("returns undefined for an unpicked provider action", () => {
    const action: ActionInput = {
      action: "",
      config: {},
      enabled: true,
      continue_on_error: false,
    };
    expect(summarizeAction(action)).toBeUndefined();
  });

  it("summarizes a choose by branch count and else", () => {
    const action: ActionInput = {
      enabled: true,
      continue_on_error: false,
      choose: [
        { when: "a", sequence: [] },
        { when: "b", sequence: [] },
      ],
      else: [
        {
          action: "automation.log",
          config: {},
          enabled: true,
          continue_on_error: false,
        },
      ],
    };
    expect(summarizeAction(action)).toBe("2 branches + else");
  });

  it("summarizes a single-branch choose without pluralizing", () => {
    const action: ActionInput = {
      enabled: true,
      continue_on_error: false,
      choose: [{ when: "a", sequence: [] }],
    };
    expect(summarizeAction(action)).toBe("1 branch");
  });

  it("summarizes a delay in seconds", () => {
    const action: ActionInput = {
      enabled: true,
      continue_on_error: false,
      delay: { seconds: 30 },
    };
    expect(summarizeAction(action)).toBe("delay 30 s");
  });

  it("summarizes a repeat count", () => {
    const action: ActionInput = {
      enabled: true,
      continue_on_error: false,
      repeat: { count: 5, sequence: [] },
    };
    expect(summarizeAction(action)).toBe("count 5");
  });

  it("summarizes variables by name", () => {
    const action: ActionInput = {
      enabled: true,
      continue_on_error: false,
      variables: { foo: "1", bar: "2" },
    };
    expect(summarizeAction(action)).toBe("set foo, bar");
  });
});

describe("summarizeCondition", () => {
  it("returns the trimmed expression source", () => {
    expect(summarizeCondition("  trigger.payload.x == 1  ")).toBe(
      "trigger.payload.x == 1",
    );
  });

  it("labels an empty expression", () => {
    expect(summarizeCondition("")).toBe("empty expression");
  });

  it("summarizes combinators by child count", () => {
    expect(summarizeCondition({ and: ["a", "b"] })).toBe("all of 2");
    expect(summarizeCondition({ or: ["a"] })).toBe("any of 1");
  });

  it("summarizes a numeric_state with bounds", () => {
    const condition: ConditionInput = {
      numeric_state: { value: "health.p95", above: 100, below: 500 },
    };
    expect(summarizeCondition(condition)).toBe("health.p95 > 100 and < 500");
  });

  it("summarizes a system state condition", () => {
    const condition: ConditionInput = {
      state: { entity: "api", status: "unhealthy" },
    };
    expect(summarizeCondition(condition)).toBe("api is unhealthy");
  });

  it("clips very long expressions", () => {
    const long = "x".repeat(200);
    const out = summarizeCondition(long);
    expect(out.length).toBeLessThanOrEqual(80);
    expect(out.endsWith("…")).toBe(true);
  });
});

describe("withArtifactReference", () => {
  it("appends the artifacts reference for a producing step with an id", () => {
    expect(
      withArtifactReference({ summary: "create", id: "open_incident", produces: "incident.incident" }),
    ).toBe("create, saves its result as \"open_incident\"");
  });
  it("uses bracket notation for ids that are not plain identifiers", () => {
    expect(withArtifactReference({ summary: undefined, id: "open-incident", produces: "x.y" })).toBe(
      'Saves its result as "open-incident"',
    );
  });
  it("leaves non-producers and id-less steps alone", () => {
    expect(withArtifactReference({ summary: "log", id: "a", produces: undefined })).toBe("log");
    expect(withArtifactReference({ summary: "create", id: undefined, produces: "x.y" })).toBe("create");
  });
});

describe("summarizeTrigger id", () => {
  it("leads with the trigger id that choose branches test", () => {
    expect(summarizeTrigger({ id: "jira", event: "integration-jira.issue_lifecycle" })).toBe(
      'named "jira"',
    );
  });
});

describe("summarizeCondition outcome", () => {
  it("falls back to the outcome id without a label", () => {
    expect(
      summarizeCondition({
        outcome: {
          id: "maintenance.system_in_maintenance",
          target: { systems: ["s1"] },
        },
      }),
    ).toBe("Any of 1 system: maintenance.system_in_maintenance");
  });

  it("reads as a sentence with the condition label, match and for", () => {
    expect(
      summarizeCondition(
        {
          outcome: {
            id: "maintenance.system_in_maintenance",
            target: { groups: ["g1"], exclude: { systems: ["s9"] } },
            match: "all",
            for: { minutes: 10 },
          },
        },
        { outcomeLabel: () => "System is in maintenance" },
      ),
    ).toBe("All of 1 group, except 1 system: System is in maintenance · for 10 min");
  });
});

describe("summarizeTrigger outcome", () => {
  it("reads an outcome trigger as a sentence", () => {
    expect(
      summarizeTrigger(
        {
          event: "healthcheck.system_unhealthy",
          id: "unhealthy",
          target: { groups: ["g1"], environments: ["prod"] },
          behavior: "first",
        },
        { outcomeLabel: "System becomes unhealthy" },
      ),
    ).toBe(
      "When 1 group in 1 environment: System becomes unhealthy · first time only",
    );
  });

  it("defaults the behaviour to each and keeps plain triggers unchanged", () => {
    expect(
      summarizeTrigger(
        { event: "healthcheck.system_unhealthy", target: { systems: ["a", "b"] } },
        { outcomeLabel: "System becomes unhealthy" },
      ),
    ).toBe("When 2 systems: System becomes unhealthy · every time");
    expect(summarizeTrigger({ event: "incident.created", id: "opened" })).toBe(
      "named \"opened\"",
    );
  });
});
