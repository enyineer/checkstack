import { describe, expect, it } from "bun:test";
import { AutomationDefinitionSchema, type Automation } from "@checkstack/automation-common";

import type { AutomationStore } from "./automation-store";
import { withActionConfigSecrets, type ActionConfigSecrets } from "./action-config-secret-store";
import { withOutcomeLatchCleanup } from "./outcomes/latch-cleanup";

const definition = AutomationDefinitionSchema.parse({
  name: "n",
  triggers: [{ event: "incident.incident.created" }],
  conditions: [],
  actions: [{ action: "automation.log", config: { message: "hi" } }],
  mode: "single",
  max_runs: 10,
});

const automation: Automation = {
  id: "a1",
  name: "A1",
  status: "enabled",
  definition,
  runAs: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

/** The options each inner store call received, so a decorator's pass-through is observable. */
function spyStore() {
  const seen: Array<{ op: string; options: unknown }> = [];
  const impl: Pick<AutomationStore, "create" | "update" | "delete" | "toggle" | "getById"> = {
    create: async (_input, options) => {
      seen.push({ op: "create", options });
      return automation;
    },
    update: async (_input, options) => {
      seen.push({ op: "update", options });
      return automation;
    },
    delete: async (_id, options) => {
      seen.push({ op: "delete", options });
    },
    toggle: async (_id, _enabled, options) => {
      seen.push({ op: "toggle", options });
      return { ...automation, status: "disabled" as const };
    },
    getById: async () => automation,
  };
  const store = impl as unknown as AutomationStore;
  return { store, seen };
}

const secrets = {
  prepare: async ({ definition: d }: { definition: unknown }) => ({ definition: d, extracted: 0 }),
  prune: async () => {},
  deleteAll: async () => {},
  withLock: <T>(_id: string, fn: () => Promise<T>) => fn(),
} as unknown as ActionConfigSecrets;

describe("store decorators pass the write hook through to the base store", () => {
  it("withActionConfigSecrets forwards onWritten / onRemoved on create, update and delete", async () => {
    const { store, seen } = spyStore();
    const decorated = withActionConfigSecrets({ store, secrets });
    const onWritten = async () => {};
    const onRemoved = async () => {};
    await decorated.create(
      { name: "A1", status: "enabled", definition, runAs: null },
      { onWritten },
    );
    await decorated.update({ id: "a1", definition }, { onWritten });
    await decorated.update({ id: "a1", name: "no definition" }, { onWritten });
    await decorated.delete("a1", { onRemoved });
    expect(seen.map((s) => s.op)).toEqual(["create", "update", "update", "delete"]);
    expect((seen[0]!.options as { onWritten: unknown }).onWritten).toBe(onWritten);
    expect((seen[1]!.options as { onWritten: unknown }).onWritten).toBe(onWritten);
    expect((seen[2]!.options as { onWritten: unknown }).onWritten).toBe(onWritten);
    expect((seen[3]!.options as { onRemoved: unknown }).onRemoved).toBe(onRemoved);
  });

  it("withOutcomeLatchCleanup forwards the hook on update, toggle and delete", async () => {
    const { store, seen } = spyStore();
    const latchStore = { deleteForAutomation: async () => {} } as never;
    const decorated = withOutcomeLatchCleanup({ store, latchStore });
    const onWritten = async () => {};
    const onRemoved = async () => {};
    await decorated.update({ id: "a1", name: "x" }, { onWritten });
    await decorated.toggle("a1", false, { onWritten });
    await decorated.delete("a1", { onRemoved });
    expect((seen[0]!.options as { onWritten: unknown }).onWritten).toBe(onWritten);
    expect((seen[1]!.options as { onWritten: unknown }).onWritten).toBe(onWritten);
    expect((seen[2]!.options as { onRemoved: unknown }).onRemoved).toBe(onRemoved);
  });
});
