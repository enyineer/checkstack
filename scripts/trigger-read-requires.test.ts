/**
 * An event reaches an automation only when its service account may read what it
 * is about. By default that is every `catalog.system` the payload marks with
 * `entityRef`. A trigger whose payload marks none must therefore say itself what
 * reading it takes (`reads`, `requiredAccessRules`, an entity kind), or be listed
 * here with the reason why its payload needs no access.
 */
import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";
import { createTriggerRegistry } from "../core/automation-backend/src/trigger-registry.ts";
import { triggerReadRequirements } from "../core/automation-backend/src/dispatch/run-as.ts";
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
        if (trigger.requiredAccessRules?.length) return false;
        return !JSON.stringify(trigger.payloadJsonSchema).includes("catalog.system");
      })
      .map((trigger) => trigger.qualifiedId)
      .toSorted();
    expect(silent).toEqual(Object.keys(NEEDS_NO_ACCESS).toSorted());
  }, 60_000);
});
