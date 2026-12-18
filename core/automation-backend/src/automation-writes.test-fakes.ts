/**
 * Test-only fakes for the shared automation write path: an in-memory
 * {@link AutomationStore} that records every write, and a write path over it.
 */
import type { EmitHookFn, OutboxExecutor } from "@checkstack/backend-api";
import {
  AutomationDefinitionSchema,
  type Automation,
} from "@checkstack/automation-common";

import { createActionRegistry, type ActionRegistry } from "./action-registry";
import type { AutomationStore } from "./automation-store";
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
 * An in-memory store honouring every field the write path sets. A write runs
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

/** A write path over `store`; `applications` are the run-as ids that exist. */
export function createTestWrites({
  automationStore,
  actionRegistry = createActionRegistry(),
  applications = ["app-1"],
  emitHook = async () => {},
}: {
  automationStore: AutomationStore;
  actionRegistry?: ActionRegistry;
  applications?: string[];
  /** Receives the `core.resource.*` announcements of every write. */
  emitHook?: EmitHookFn;
}): AutomationWrites {
  return createAutomationWrites({
    automationStore,
    actionRegistry,
    emitHook,
    authClient: {
      enrichApplicationPrincipal: async ({ applicationId }) =>
        applications.includes(applicationId)
          ? {
              id: applicationId,
              name: applicationId,
              roles: [],
              teamIds: [],
              accessRules: [],
            }
          : null,
    },
  });
}
