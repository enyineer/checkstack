/**
 * Test-only fakes for the shared automation write path: an in-memory
 * {@link AutomationStore} that records every write, and a write path over it.
 */
import { z } from "zod";
import { type EmitHookFn, type OutboxExecutor } from "@checkstack/backend-api";
import { defineAccessRule, testPluginMetadata, Versioned } from "@checkstack/common";
import { defineAction, defineTrigger } from "@checkstack/automation-backend-api";
import {
  AutomationDefinitionSchema,
  type Automation,
} from "@checkstack/automation-common";

import { createActionRegistry, type ActionRegistry } from "./action-registry";
import type { AutomationStore } from "./automation-store";
import { createTriggerRegistry, type TriggerRegistry } from "./trigger-registry";
import { createAutomationWrites, type AutomationWrites } from "./automation-writes";

export type StoreCall =
  | { op: "create"; id: string }
  | { op: "update"; id: string }
  | { op: "delete"; id: string };

/**
 * The transaction handle the recording store hands to a write's hook: tests
 * assert the lifecycle emission received exactly this object.
 */
export const RECORDED_TX: OutboxExecutor = { execute: async () => {} };

/**
 * An in-memory store honoring every field the write path sets. A write runs
 * its `onWritten` / `onRemoved` hook with {@link RECORDED_TX}; when the hook
 * throws, the write is rolled back (as the real store's transaction would).
 */
export function createRecordingAutomationStore(): AutomationStore & {
  rows: Map<string, Automation>;
  calls: StoreCall[];
} {
  const rows = new Map<string, Automation>();
  const calls: StoreCall[] = [];
  let counter = 0;
  const store: AutomationStore = {
    async create(input, options) {
      const id = options?.id ?? `auto-${++counter}`;
      const now = new Date();
      const row: Automation = {
        id,
        name: input.name,
        description: input.description,
        group: input.group,
        status: input.status,
        definition: AutomationDefinitionSchema.parse(input.definition),
        runAs: input.runAs,
        managedBy: input.managedBy,
        createdAt: now,
        updatedAt: now,
      };
      await options?.onWritten?.({ tx: RECORDED_TX, automation: row });
      rows.set(id, row);
      calls.push({ op: "create", id });
      return row;
    },
    async update(input, options) {
      const existing = rows.get(input.id);
      if (!existing) throw new Error(`Automation ${input.id} not found`);
      const row: Automation = {
        ...existing,
        name: input.name ?? existing.name,
        description:
          input.description === undefined
            ? existing.description
            : (input.description ?? undefined),
        group: input.group === undefined ? existing.group : (input.group ?? undefined),
        status: input.status ?? existing.status,
        definition:
          input.definition === undefined
            ? existing.definition
            : AutomationDefinitionSchema.parse(input.definition),
        runAs: input.runAs === undefined ? existing.runAs : input.runAs,
        managedBy:
          input.managedBy === undefined
            ? existing.managedBy
            : (input.managedBy ?? undefined),
        updatedAt: new Date(),
      };
      await options?.onWritten?.({ tx: RECORDED_TX, automation: row });
      rows.set(input.id, row);
      calls.push({ op: "update", id: input.id });
      return row;
    },
    async delete(id, options) {
      await options?.onRemoved?.({ tx: RECORDED_TX });
      rows.delete(id);
      calls.push({ op: "delete", id });
    },
    async toggle(id, enabled, options) {
      const existing = rows.get(id);
      if (!existing) throw new Error(`Automation ${id} not found`);
      const row: Automation = { ...existing, status: enabled ? "enabled" : "disabled" };
      await options?.onWritten?.({ tx: RECORDED_TX, automation: row });
      rows.set(id, row);
      return row;
    },
    async getById(id) {
      return rows.get(id);
    },
    async list() {
      const items = [...rows.values()];
      return { items, total: items.length };
    },
    async listGroups() {
      return [];
    },
    async findEnabledByTriggerEvent() {
      return [];
    },
    async listEnabled() {
      return [];
    },
  };
  return Object.assign(store, { rows, calls });
}

/** A trigger setup that subscribes to nothing. */
const unsubscribe = async () => {};
const neverFires = async () => unsubscribe;

/**
 * Registries that know EVERY trigger and action id: one nobody registered has an
 * open payload and an open config. For tests about storing, not validating.
 */
export function permissiveRegistries({
  triggerRegistry = createTriggerRegistry(),
  actionRegistry = createActionRegistry(),
  produces = {},
}: {
  triggerRegistry?: TriggerRegistry;
  actionRegistry?: ActionRegistry;
  /** Artifact type (`<plugin>.<name>`) an unregistered action id produces. */
  produces?: Record<string, string>;
} = {}): { triggerRegistry: TriggerRegistry; actionRegistry: ActionRegistry } {
  const owner = { pluginId: "anything", title: "Anything" };
  const open = z.record(z.string(), z.unknown());
  const triggers = createTriggerRegistry();
  triggers.register(
    defineTrigger({
      id: "trigger",
      label: "Anything",
      category: "Test",
      payloadSchema: open,
      setup: neverFires,
    }),
    owner,
  );
  const actions = createActionRegistry();
  actions.register(
    defineAction({
      id: "action",
      label: "Anything",
      category: "Test",
      config: new Versioned({ version: 1, schema: open }),
      execute: async () => ({ ok: true }),
    }),
    owner,
  );
  return {
    triggerRegistry: {
      ...triggerRegistry,
      getTrigger: (id) =>
        triggerRegistry.getTrigger(id) ?? triggers.getTrigger("anything.trigger"),
    },
    actionRegistry: {
      ...actionRegistry,
      getAction: (id) => {
        const registered = actionRegistry.getAction(id);
        if (registered) return registered;
        const anything = actions.getAction("anything.action");
        const artifactType = produces[id];
        return anything && artifactType
          ? {
              ...anything,
              ownerPluginId: artifactType.slice(0, artifactType.indexOf(".")),
              produces: artifactType,
            }
          : anything;
      },
    },
  };
}

/** The rule the account needs to receive `test.watched`. */
export const WATCH_RULE = defineAccessRule({
  plugin: testPluginMetadata({ pluginId: "test" }),
  resource: "watch",
  level: "read",
  label: "Watched thing",
  labelPlural: "Watched things",
  description: "Watch things",
});

/** A registry with one trigger that needs {@link WATCH_RULE}. */
export function gatedTriggerRegistry(): TriggerRegistry {
  const registry = createTriggerRegistry();
  registry.register(
    defineTrigger({
      id: "watched",
      label: "Something watched changed",
      category: "Test",
      payloadSchema: z.object({}),
      setup: neverFires,
      requiredAccessRules: [WATCH_RULE],
    }),
    testPluginMetadata({ pluginId: "test" }),
  );
  return registry;
}

/** A write path over `store`; `applications` are the run-as ids that exist. */
export function createTestWrites({
  automationStore,
  registries = permissiveRegistries(),
  applications = ["app-1"],
  accessRules = {},
  emitHook = async () => {},
}: {
  automationStore: AutomationStore;
  /** Defaults to ones that accept every trigger and action id. */
  registries?: Parameters<typeof createAutomationWrites>[0]["registries"];
  applications?: string[];
  /** The access rules of a run-as id (none by default). */
  accessRules?: Record<string, string[]>;
  /** Receives the `core.resource.*` announcements of every write. */
  emitHook?: EmitHookFn;
}): AutomationWrites {
  return createAutomationWrites({
    automationStore,
    registries,
    emitHook,
    authClient: {
      enrichApplicationPrincipal: async ({ applicationId }) =>
        applications.includes(applicationId)
          ? {
              id: applicationId,
              name: applicationId,
              roles: [],
              teamIds: [],
              accessRules: accessRules[applicationId] ?? [],
            }
          : null,
    },
  });
}
