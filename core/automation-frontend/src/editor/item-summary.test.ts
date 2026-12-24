import { describe, expect, it } from "bun:test";
import type { ActionInput, ConditionInput, Trigger } from "@checkstack/automation-common";
import {
  isResultUsed,
  summarizeAction,
  summarizeCondition,
  summarizeTrigger,
  withResultNote,
  type SummaryNames,
} from "./item-summary";

const base = { enabled: true, continue_on_error: false } as const;

const names: SummaryNames = {
  targets: ({ id }) => ({ s1: "checkout-api", s2: "billing", g1: "Payments" })[id],
  action: (id) =>
    ({ "catalog.update_metadata": "Change the details of a system." })[id],
  trigger: (id) => ({ "incident.resolved": "Incident resolved" })[id],
  result: (id) => ({ "integration-jira.issue": "Jira issue" })[id],
  outcome: (id) => ({ "maintenance.in_maintenance": "System is in maintenance" })[id],
};

/** One of every kind of step, and what its card says. */
const STEPS: ReadonlyArray<[string, ActionInput, string]> = [
  ["action", { ...base, action: "catalog.update_metadata", config: { systemId: "s1" } }, "Change the details of a system, for checkout-api"],
  ["action without a name", { ...base, action: "gone.do_it", config: { systemId: "sys_9" } }, "For 1 system"],
  ["action not picked", { ...base, action: "", config: {} }, "Pick what this step does"],
  ["choose", { ...base, choose: [{ when: "a", sequence: [] }, { when: "b", sequence: [] }] }, "Tries 2 paths"],
  ["choose with a fallback", { ...base, choose: [{ when: "a", sequence: [] }], else: [{ ...base, delay: { seconds: 1 } }] }, "Tries 1 path, and does something else when none fits"],
  ["parallel", { ...base, parallel: [{ ...base, delay: { seconds: 1 } }, { ...base, delay: { seconds: 2 } }] }, "Does 2 steps at the same time"],
  ["sequence", { ...base, sequence: [{ ...base, delay: { seconds: 1 } }] }, "Does 1 step in order"],
  ["repeat count", { ...base, repeat: { count: 5, sequence: [] } }, "Repeats 5 times"],
  ["repeat for each", { ...base, repeat: { for_each: "{{ trigger.payload.system_ids }}", sequence: [] } }, "Repeats for each entry of a list"],
  ["repeat while", { ...base, repeat: { while: "variables.go_on", sequence: [] } }, "Repeats while its condition is met"],
  ["repeat until", { ...base, repeat: { until: "variables.done_now", sequence: [] } }, "Repeats until its condition is met"],
  ["delay", { ...base, delay: { seconds: 300 } }, "Waits 5 minutes"],
  ["delay worked out", { ...base, delay: { template: "{{ variables.wait_for }}" } }, "Waits for a time worked out during the run"],
  ["stop", { ...base, stop: { reason: "No owner for {{ trigger.payload.system_id }}", error: true } }, "Stops the run as failed: No owner for …"],
  ["variables", { ...base, variables: { ticket_key: "1", owner: "2" } }, "Keeps 2 values for later steps"],
  ["condition", { ...base, condition: 'trigger.payload.new_status == "in_progress"' }, "Goes on only when: New status is in progress"],
  ["wait for trigger", { ...base, wait_for_trigger: { event: "incident.resolved" } }, "Waits for: Incident resolved"],
  ["wait for an unknown trigger", { ...base, wait_for_trigger: { event: "gone.by_now" } }, "Waits until something happens"],
  ["wait until", { ...base, wait_until: { condition: "variables.open_count < 3" } }, "Waits until: Open count is less than 3"],
  ["set subject", { ...base, set_subject: { systems: ["s1", "s2"], mode: "replace" } }, "Makes the run about checkout-api and billing"],
  ["set subject from a result", { ...base, set_subject: { from: "{{ artifacts.open_incident.incident }}", mode: "add" } }, "Makes the run also about the system of an earlier step"],
  ["find result", { ...base, find_artifact: { type: "integration-jira.issue", key: "subject", state: "open" } }, "Looks for the newest open Jira issue of this run's system"],
  ["find unknown result", { ...base, find_artifact: { type: "gone.old_thing", from: "any_automation", state: "any" } }, "Looks for the newest result, from any automation"],
  ["close result", { ...base, close_artifact: { artifact: "{{ artifacts.open_issue.issue }}" } }, "Marks the result of an earlier step as done"],
] as ReadonlyArray<[string, ActionInput, string]>;

const TRIGGERS: ReadonlyArray<[string, Trigger, string | undefined]> = [
  ["plain", { id: "opened_1", event: "incident.created" }, undefined],
  ["with a filter and a wait", { event: "incident.created", filter: "trigger.payload.sev == 1", for: { minutes: 5 } }, "Only when its condition is met, if it lasts 5 minutes"],
  ["with a rate", { event: "healthcheck.check_failed", window: { count: 3, minutes: 60, refire: "once", partitionBy: "trigger.payload.system_id" } }, "After it happened 3 times within 1 hour"],
];

const CONDITIONS: ReadonlyArray<[string, ConditionInput, string]> = [
  ["empty", "", "Write the condition"],
  ["expression", 'trigger.payload.severity == "critical" && trigger.payload.count > 3', "Severity is critical and count is greater than 3"],
  ["expression nobody can put in words", "len(trigger.payload.system_ids) > variables.max_n", "A condition you wrote yourself"],
  ["and", { and: ["a", "b"] }, "All of 2 conditions"],
  ["or", { or: ["a"] }, "Any of 1 condition"],
  ["not", { not: { or: ["a", "b"] } }, "Not: Any of 2 conditions"],
  ["numbers", { numeric_state: { value: "{{ health.latency_ms }}", above: 100, below: 500 } }, "Latency ms is above 100 and below 500"],
  ["time", { time: { after: "08:00", before: "18:00" } }, "Between 08:00 and 18:00"],
  ["system state", { state: { entity: "s1", status: "unhealthy" } }, "checkout-api is unhealthy"],
  ["state of a system without a name", { state: { entity: "{{ trigger.payload.system_id }}", status: "healthy" } }, "The system is healthy"],
  ["outcome", { outcome: { id: "maintenance.in_maintenance", target: { groups: ["g1"] }, for: { minutes: 10 } } }, "Any of group Payments: System is in maintenance, if it lasts 10 minutes"],
  ["outcome without a system", { outcome: { id: "maintenance.in_maintenance", target: {} } }, "Pick the systems this is about"],
  ["unknown outcome", { outcome: { id: "gone.old_one", target: { systems: ["s1"] } } }, "Any of system checkout-api: an unknown check"],
];

describe("what the cards say", () => {
  for (const [label, step, text] of STEPS) {
    it(`step: ${label}`, () => expect(summarizeAction(step, names)).toBe(text));
  }
  for (const [label, trigger, text] of TRIGGERS) {
    it(`trigger: ${label}`, () => expect(summarizeTrigger(trigger)).toBe(text));
  }
  for (const [label, condition, text] of CONDITIONS) {
    it(`condition: ${label}`, () => expect(summarizeCondition(condition, names)).toBe(text));
  }

  it("covers every kind of step, with no key, no template and no raw seconds", () => {
    const sentences = [
      ...STEPS.flatMap(([, step]) => [summarizeAction(step, names), summarizeAction(step)]),
      ...TRIGGERS.map(([, trigger]) => summarizeTrigger(trigger)),
      ...CONDITIONS.flatMap(([, condition]) => [
        summarizeCondition(condition, names),
        summarizeCondition(condition),
      ]),
    ].filter((text) => text !== undefined);
    for (const text of sentences) {
      expect(text).not.toMatch(/\w_\w/);
      expect(text).not.toContain("{{");
      expect(text).not.toMatch(/\b\d{3,}\s?s\b/);
      expect(text).not.toMatch(/\b\w+\.\w+\b/);
    }
  });

  it("clips a long line", () => {
    const text = summarizeAction({ ...base, stop: { reason: "x ".repeat(200), error: false } })!;
    expect(text.length).toBeLessThanOrEqual(120);
    expect(text.endsWith("…")).toBe(true);
  });
});

describe("an outcome trigger", () => {
  it("asks for the systems first", () => {
    expect(
      summarizeTrigger({ event: "x.y" }, { outcomeLabel: "Incident opened" }),
    ).toBe("Pick the systems this is about");
  });

  it("reads as a sentence with names", () => {
    expect(
      summarizeTrigger(
        { event: "x.y", target: { groups: ["g1"] }, behavior: "first" },
        { outcomeLabel: "System becomes unhealthy", names: names.targets },
      ),
    ).toBe("When group Payments: System becomes unhealthy, first time only");
  });
});

describe("the result of a step", () => {
  const definition = {
    actions: [
      { id: "open_incident" },
      { config: { text: "{{ artifacts.open_incident.incident.id }}" } },
      { config: { text: '{{ artifacts["odd-id"].x }} {{ artifacts.longer_id.y }}' } },
    ],
  };

  it("is used only when another step reads it", () => {
    expect(isResultUsed({ definition, id: "open_incident" })).toBe(true);
    expect(isResultUsed({ definition, id: "odd-id" })).toBe(true);
    expect(isResultUsed({ definition, id: "longer" })).toBe(false);
    expect(isResultUsed({ definition, id: "open" })).toBe(false);
  });

  it("is mentioned only then", () => {
    expect(withResultNote({ summary: "Open an incident", used: false })).toBe("Open an incident");
    expect(withResultNote({ summary: "Open an incident", used: true })).toBe(
      "Open an incident, later steps use its result",
    );
    expect(withResultNote({ summary: undefined, used: true })).toBe("Later steps use its result");
  });
});
