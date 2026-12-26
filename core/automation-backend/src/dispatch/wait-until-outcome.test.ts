/**
 * A `wait_until` on an outcome condition suspends with a kind-wildcard wake
 * ref for the outcome's entity kind, and a change of that kind re-resolves
 * the target and the durable state, then resumes the run.
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  AutomationDefinitionSchema,
  type EntityChanged,
} from "@checkstack/automation-common";
import {
  definePluginMetadata,
  SYSTEM_ACTOR,
  testPluginMetadata,
  Versioned,
} from "@checkstack/common";
import { entityKind } from "@checkstack/common";

import { createActionRegistry } from "../action-registry";
import type { AutomationStore } from "../automation-store";
import { createChangeDeriverRegistry } from "../entity/change-derivers";
import { lookupOf, sampleCatalog } from "../outcomes/fake-target-providers";
import { createOutcomeRegistry } from "../outcomes/outcome-registry";
import { dispatchTrigger } from "./engine";
import { routeEntityChange } from "./stage1-router";
import { handleDispatchJob } from "./stage2-dispatch";
import { makeDispatchDeps, makeRecordingAction, testPlugin } from "./test-fixtures";
import type { DispatchDeps, LoadedAutomation } from "./types";

function storeFor(auto: LoadedAutomation): AutomationStore {
  return {
    create: async () => {
      throw new Error("nope");
    },
    update: async () => {
      throw new Error("nope");
    },
    delete: async () => {},
    toggle: async () => {
      throw new Error("nope");
    },
    getById: async (id) =>
      id === auto.id
        ? {
            id: auto.id,
            name: auto.name,
            description: undefined,
            status: auto.status,
            definition: auto.definition,
            runAs: auto.runAs,
            managedBy: undefined,
            createdAt: new Date(),
            updatedAt: new Date(),
          }
        : undefined,
    list: async () => ({ items: [], total: 0 }),
    listGroups: async () => [],
    findEnabledByTriggerEvent: async () => [auto],
    listEnabled: async () => [auto],
  };
}

describe("wait_until on an outcome condition", () => {
  it("wakes on a change of the outcome's kind and resumes once every member holds", async () => {
    const rows = new Map<string, Record<string, unknown>>([
      ["s1", { active: true }],
      ["s2", { active: false }],
      ["s3", { active: true }],
    ]);
    const entityResolverFor: DispatchDeps["entityResolverFor"] = (kind) =>
      kind === "maint"
        ? async (ids) =>
            Object.fromEntries(ids.flatMap((id) => (rows.has(id) ? [[id, rows.get(id)!]] : [])))
        : undefined;

    const outcomes = createOutcomeRegistry();
    outcomes.register(
      {
        id: "system_in_maintenance",
        shape: "state",
        domain: "maintenance",
        label: "Maintenance starts",
        conditionLabel: "System is in maintenance",
        entityKind: entityKind("maint"),
        targetDimensions: ["groups"],
        latestInstanceFor: async ({ systemId }) => systemId,
        params: new Versioned({ version: 1, schema: z.object({}) }),
        holds: ({ state }) => state.active === true,
        anchor: ({ entityId }) => ({ systemIds: [entityId] }),
        instancesFor: async ({ systemIds }) => [...systemIds],
      },
      definePluginMetadata(testPluginMetadata({ pluginId: "maint" })),
    );
    const catalog = sampleCatalog();

    const actions = createActionRegistry();
    const rec = makeRecordingAction();
    actions.register(rec.definition, testPlugin);
    const { deps, runs } = makeDispatchDeps({ actions, entityResolverFor });
    deps.outcomeConditions = {
      outcomes,
      targets: lookupOf(Object.values(catalog)),
    };

    const definition = AutomationDefinitionSchema.parse({
      name: "WU",
      triggers: [{ event: "test.event" }],
      actions: [
        {
          wait_until: {
            condition: {
              outcome: {
                id: "maint.system_in_maintenance",
                target: { groups: ["g_pay"] },
                match: "all",
              },
            },
          },
        },
        { action: "test.record", config: { value: "all-in-maintenance" } },
      ],
    });
    const auto: LoadedAutomation = {
      id: "auto-1",
      name: "WU",
      status: "enabled",
      definition,
      runAs: "app-test",
    };

    const result = await dispatchTrigger(deps, {
      automation: auto,
      triggerId: "test_event",
      triggerEventId: "test.event",
      payload: {},
      contextKey: null,
    });
    expect(result.status).toBe("waiting");
    const lock = [...runs.waitLocks.values()][0]!;
    expect([...(runs.wakeRefs.get(lock.id) ?? [])]).toEqual(["maint:*"]);

    rows.set("s2", { active: true });
    const changed: EntityChanged = {
      kind: "maint",
      id: "s2",
      prev: { active: false },
      next: { active: true },
      delta: { active: true },
      changedFields: ["active"],
      actor: SYSTEM_ACTOR,
      occurredAt: new Date().toISOString(),
    };
    const jobs = await routeEntityChange({
      deps,
      automationStore: storeFor(auto),
      changeDerivers: createChangeDeriverRegistry(),
      changed,
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.reason).toBe("wake");
    await handleDispatchJob({
      deps,
      automationStore: storeFor(auto),
      changeDerivers: createChangeDeriverRegistry(),
      job: jobs[0]!,
    });

    expect(runs.runs.get(result.runId)?.status).toBe("success");
    expect(rec.calls.map((c) => c.value)).toEqual(["all-in-maintenance"]);
  });
});
