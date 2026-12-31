import { describe, expect, it } from "bun:test";

import {
  collectTriggerEventIdAliasIssues,
  rewriteTriggerEventIdAlias,
} from "./trigger-event-id-alias";

describe("rewriteTriggerEventIdAlias", () => {
  it("rewrites the dot and both bracket spellings anywhere in the definition", () => {
    const { definition, rewritten } = rewriteTriggerEventIdAlias({
      triggers: [{ event: "x.y", filter: "trigger.eventId == 'x.y'" }],
      actions: [
        { action: "a", config: { m: `{{ trigger["eventId"] }} {{ trigger['eventId'] }}` } },
      ],
    });
    expect(rewritten).toBe(3);
    expect(definition).toEqual({
      triggers: [{ event: "x.y", filter: "trigger.event == 'x.y'" }],
      actions: [{ action: "a", config: { m: `{{ trigger["event"] }} {{ trigger['event'] }}` } }],
    });
  });

  it("leaves look-alikes and the canonical key untouched (same object back)", () => {
    const input = {
      conditions: ["mytrigger.eventId", "trigger.eventIdX", "trigger.event", "$trigger.eventId"],
    };
    const result = rewriteTriggerEventIdAlias(input);
    expect(result.rewritten).toBe(0);
    expect(result.definition).toBe(input);
  });
});

describe("collectTriggerEventIdAliasIssues", () => {
  it("reports one issue per offending string with its path", () => {
    const issues = collectTriggerEventIdAliasIssues({
      conditions: ["trigger.eventId == 'a' && trigger.eventId != 'b'"],
      actions: [{ config: { list: ["ok", "{{ trigger.eventId }}"] } }],
    });
    expect(issues.map((issue) => issue.path)).toEqual([
      ["conditions", 0],
      ["actions", 0, "config", "list", 1],
    ]);
    expect(issues[0]?.message).toContain('Use "trigger.event"');
  });

  it("returns nothing for a clean definition", () => {
    expect(collectTriggerEventIdAliasIssues({ conditions: ["trigger.event == 'a'"] })).toEqual(
      [],
    );
  });
});
