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

  describe("the id of a trigger that has none", () => {
    const definitionWith = ({ event, when }: { event: string; when: string }) => ({
      triggers: [{ event }, { id: "own", event }],
      actions: [{ choose: [{ when, sequence: [] }] }],
    });
    const before = 'trigger.id == "automation_numeric_state"';

    it("stays what the definition refers to, also when the event was renamed already", () => {
      for (const event of ["automation.numeric_state", "healthcheck.numeric_state"]) {
        const { definition, rewritten } = rewriteMovedTriggerIds(
          definitionWith({ event, when: before }),
        );
        expect(definition.triggers).toEqual([
          { event: "healthcheck.numeric_state", id: "automation_numeric_state" },
          { id: "own", event: "healthcheck.numeric_state" },
        ]);
        expect(rewritten).toBeGreaterThan(0);
        expect(rewriteMovedTriggerIds(definition)).toEqual({ definition, rewritten: 0 });
      }
    });

    it("is not added when nothing refers to it or the new id is used", () => {
      for (const when of ["true", `${before} || trigger.id == "healthcheck_numeric_state"`]) {
        const definition = definitionWith({ event: "healthcheck.numeric_state", when });
        expect(rewriteMovedTriggerIds(definition)).toEqual({ definition, rewritten: 0 });
      }
    });

    it("is not added when another trigger has it", () => {
      const definition = {
        triggers: [
          { event: "healthcheck.numeric_state" },
          { id: "automation_numeric_state", event: "incident.created" },
        ],
        actions: [],
      };
      expect(rewriteMovedTriggerIds(definition)).toEqual({ definition, rewritten: 0 });
    });
  });
});
