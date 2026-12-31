import { describe, expect, it } from "bun:test";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import { defineAction } from "@checkstack/automation-backend-api";
import { testPluginMetadata, Versioned } from "@checkstack/common";
import { z } from "zod";
import { createActionRegistry } from "./action-registry";
import {
  createRecordingAutomationStore,
  createTestWrites,
  gatedTriggerRegistry,
  permissiveRegistries,
  WATCH_RULE,
} from "./automation-writes.test-fakes";

/** Pins who may be the service account of a trigger with an access rule. */
const definition = (event: string, name = "A") =>
  AutomationDefinitionSchema.parse({
    name,
    triggers: [{ event }],
    conditions: [],
    actions: [],
  });
const WATCHED = definition("test.watched");
const OPEN = definition("other.event");

function setup() {
  const store = createRecordingAutomationStore();
  const writes = createTestWrites({
    automationStore: store,
    registries: permissiveRegistries({ triggerRegistry: gatedTriggerRegistry() }),
    applications: ["holds", "lacks"],
    accessRules: { holds: [WATCH_RULE.qualifiedId] },
  });
  const save = (runAs: string, next = WATCHED) =>
    writes.create({
      input: { name: "A", status: "enabled", definition: next, runAs },
    });
  return { store, writes, save };
}

describe("triggers that need an access rule", () => {
  it("are saved with an account that holds it, and refused with another", async () => {
    const { store, save } = setup();
    await save("holds");
    await expect(save("lacks")).rejects.toThrow(/may not receive "test.watched"/);
    expect(store.rows.size).toBe(1);
  });

  it("are refused when an update adds the trigger or changes the account", async () => {
    const { writes, save } = setup();
    const { automation: open } = await save("lacks", OPEN);
    await expect(
      writes.update({ input: { id: open.id, definition: WATCHED } }),
    ).rejects.toThrow(WATCH_RULE.qualifiedId);
    const { automation: watched } = await save("holds");
    await expect(
      writes.update({ input: { id: watched.id, runAs: "lacks" } }),
    ).rejects.toThrow(WATCH_RULE.qualifiedId);
  });

  it("do not lock an automation that was saved before the rule existed", async () => {
    const { store, writes, save } = setup();
    const { automation } = await save("holds");
    store.rows.set(automation.id, { ...automation, runAs: "lacks" });
    const updated = await writes.update({
      input: { id: automation.id, definition: definition("test.watched", "B") },
    });
    expect(updated?.automation.definition.name).toBe("B");
  });

  it("are reported by a check without a write", async () => {
    const { writes } = setup();
    expect(await writes.collectIssues({ definition: WATCHED, runAs: "holds" })).toEqual([]);
    expect(await writes.collectIssues({ definition: WATCHED, runAs: "lacks" })).toMatchObject([
      { path: ["triggers", 0, "event"] },
    ]);
  });
});

describe("steps that need an access rule", () => {
  const actionRegistry = createActionRegistry();
  actionRegistry.register(
    defineAction({
      id: "spend",
      label: "Spend",
      category: "Test",
      config: new Versioned({ version: 1, schema: z.object({}) }),
      requiredAccessRules: [WATCH_RULE],
      execute: async () => ({ ok: true }),
    }),
    testPluginMetadata({ pluginId: "test" }),
  );
  const spending = AutomationDefinitionSchema.parse({
    name: "A",
    triggers: [{ event: "other.event" }],
    actions: [{ choose: [{ when: "true", sequence: [{ action: "test.spend" }] }] }],
  });
  const steps = () => {
    const writes = createTestWrites({
      automationStore: createRecordingAutomationStore(),
      registries: permissiveRegistries({ actionRegistry }),
      applications: ["holds", "lacks"],
      accessRules: { holds: [WATCH_RULE.qualifiedId] },
    });
    const save = (runAs: string) =>
      writes.create({
        input: { name: "A", status: "enabled", definition: spending, runAs },
      });
    return { writes, save };
  };

  it("are saved with an account that holds it, and refused with another", async () => {
    const { writes, save } = steps();
    await save("holds");
    await expect(save("lacks")).rejects.toThrow(/may not run "test.spend"/);
    expect(await writes.collectIssues({ definition: spending, runAs: "lacks" })).toMatchObject([
      { path: ["actions", 0, "choose", 0, "sequence", 0, "action"] },
    ]);
  });
});
