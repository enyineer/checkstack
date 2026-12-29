/**
 * An event reaches an automation only when its service account may read what it
 * is about. An entity change asks for what its entity type declares
 * (`readRequires`). Every other trigger must say it itself, with `reads` or
 * `requiredAccessRules`: the default, each `catalog.system` in the payload, says
 * nothing about another object the payload tells about and asks for nothing when
 * the payload names no system. Or it is listed here with the reason why its
 * payload needs no access.
 */
import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";
import { createTriggerRegistry } from "../core/automation-backend/src/trigger-registry.ts";
import { sortCalls } from "./automation-registrations.logic.ts";

const NEEDS_NO_ACCESS: Readonly<Record<string, string>> = {
  "notification.delivered":
    "Ids of one delivery attempt, its channel and its error; neither the recipient nor the message is in it.",
  "notification.failed":
    "Ids of one delivery attempt, its channel and its error; neither the recipient nor the message is in it.",
};

describe("automation triggers", () => {
  it("all say what the service account must be able to read", async () => {
    const captured = await captureRegistrations({
      root: join(import.meta.dir, ".."),
      afterPluginsReady: true,
    });
    const registry = createTriggerRegistry();
    for (const { pluginId, triggers } of sortCalls(captured).contributions) {
      for (const trigger of triggers ?? []) registry.register(trigger, { pluginId });
    }
    const registered = registry.getTriggers();
    expect(registered.length).toBeGreaterThan(20);
    const silent = registered
      .filter((trigger) => {
        if (trigger.reads || trigger.entityKind) return false;
        return !trigger.requiredAccessRules?.length;
      })
      .map((trigger) => trigger.qualifiedId)
      .toSorted();
    expect(silent).toEqual(Object.keys(NEEDS_NO_ACCESS).toSorted());
  }, 60_000);
});
