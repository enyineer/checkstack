import { describe, expect, it } from "bun:test";
import { rewriteMovedTriggerIds } from "./moved-trigger-ids";

describe("rewriteMovedTriggerIds", () => {
  it("rewrites the moved numeric_state trigger id in triggers and waits", () => {
    const before = {
      name: "Slow",
      triggers: [
        {
          event: "automation.numeric_state",
          config: { field: "latencyMs", above: 1 },
        },
      ],
      actions: [{ wait_for_trigger: { event: "automation.numeric_state" } }],
    };
    const { definition, rewritten } = rewriteMovedTriggerIds(before);
    expect(rewritten).toBe(2);
    expect(JSON.stringify(definition)).not.toContain(
      "automation.numeric_state",
    );
    expect((definition.triggers as Array<{ event: string }>)[0]?.event).toBe(
      "healthcheck.numeric_state",
    );
  });

  it("is idempotent and leaves other definitions untouched", () => {
    const untouched = {
      name: "x",
      triggers: [{ event: "incident.created" }],
      actions: [],
    };
    expect(rewriteMovedTriggerIds(untouched)).toEqual({
      definition: untouched,
      rewritten: 0,
    });
    const once = rewriteMovedTriggerIds({
      triggers: [{ event: "automation.numeric_state" }],
    }).definition;
    expect(rewriteMovedTriggerIds(once).rewritten).toBe(0);
  });
});
