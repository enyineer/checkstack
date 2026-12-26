import { describe, it, expect } from "bun:test";
import {
  automationSpec,
  deleteAutomationEntity,
  GITOPS_MANAGED_BY,
  reconcileAutomation,
} from "./gitops-kinds";
import {
  createRecordingAutomationStore,
  createTestWrites,
} from "./automation-writes.test-fakes";

const logger = { info: () => {} };

const spec = {
  name: "Notify on incident",
  triggers: [{ event: "incident.created" }],
  conditions: [],
  actions: [{ action: "automation.log", config: { message: "hi" } }],
  mode: "single",
  max_runs: 10,
};

function harness() {
  const store = createRecordingAutomationStore();
  const writes = createTestWrites({ automationStore: store });
  return { store, writes };
}

describe("reconcileAutomation", () => {
  it("creates a new automation on first reconcile, tagging managed_by=gitops", async () => {
    const { store, writes } = harness();
    const result = await reconcileAutomation({
      writes,
      entity: { metadata: { name: "notify" }, spec: spec as never },
      logger,
    });
    const row = store.rows.get(result.entityId);
    expect(row?.managedBy).toBe(GITOPS_MANAGED_BY);
    expect(row?.status).toBe("enabled");
    expect(row?.runAs).toBeNull();
  });

  it("uses metadata.title for the name when present", async () => {
    const { store, writes } = harness();
    const result = await reconcileAutomation({
      writes,
      entity: {
        metadata: { name: "notify", title: "Notify on incident" },
        spec: spec as never,
      },
      logger,
    });
    expect(store.rows.get(result.entityId)?.name).toBe("Notify on incident");
  });

  it("needs no spec.name and ignores one that disagrees with the title", async () => {
    const { name: _name, ...unnamed } = spec;
    expect(automationSpec.specSchema.safeParse(unnamed).success).toBe(true);
    const { store, writes } = harness();
    for (const candidate of [unnamed, { ...unnamed, name: "Old name" }]) {
      const result = await reconcileAutomation({
        writes,
        entity: { metadata: { name: "notify", title: "Tell the team" }, spec: candidate as never },
        logger,
      });
      const row = store.rows.get(result.entityId);
      expect(row?.name).toBe("Tell the team");
      expect(row?.definition).toMatchObject({ name: "Tell the team" });
    }
  });

  it("still checks the definition as a whole", () => {
    const result = automationSpec.specSchema.safeParse({
      triggers: [{ event: "incident.created", filter: "{{ trigger.payload.x }}" }],
    });
    expect(result.success).toBe(false);
  });

  it("updates in place when an existingEntityId is given", async () => {
    const { store, writes } = harness();
    const first = await reconcileAutomation({
      writes,
      entity: { metadata: { name: "notify" }, spec: spec as never },
      logger,
    });
    const result = await reconcileAutomation({
      writes,
      entity: { metadata: { name: "notify", title: "Renamed" }, spec: spec as never },
      existingEntityId: first.entityId,
      logger,
    });
    expect(result.entityId).toBe(first.entityId);
    expect(store.calls.map((call) => call.op)).toEqual(["create", "update"]);
    const row = store.rows.get(first.entityId);
    expect(row?.name).toBe("Renamed");
    expect(row?.managedBy).toBe(GITOPS_MANAGED_BY);
  });

  it("falls back to create when the existing row has vanished", async () => {
    const { store, writes } = harness();
    const result = await reconcileAutomation({
      writes,
      entity: { metadata: { name: "notify" }, spec: spec as never },
      existingEntityId: "gone",
      logger,
    });
    expect(result.entityId).not.toBe("gone");
    expect(store.calls.map((call) => call.op)).toEqual(["create"]);
  });

  it("carries the group from metadata.labels.group on create and update", async () => {
    const { store, writes } = harness();
    const created = await reconcileAutomation({
      writes,
      entity: {
        metadata: { name: "notify", labels: { group: "Alerting" } },
        spec: spec as never,
      },
      logger,
    });
    expect(store.rows.get(created.entityId)?.group).toBe("Alerting");
    await reconcileAutomation({
      writes,
      entity: {
        metadata: { name: "notify", labels: { group: "Networking" } },
        spec: spec as never,
      },
      existingEntityId: created.entityId,
      logger,
    });
    expect(store.rows.get(created.entityId)?.group).toBe("Networking");
  });

  it("leaves the group unset when the label is absent or blank", async () => {
    const { store, writes } = harness();
    const result = await reconcileAutomation({
      writes,
      entity: {
        metadata: { name: "notify", labels: { group: "  " } },
        spec: spec as never,
      },
      logger,
    });
    expect(store.rows.get(result.entityId)?.group).toBeUndefined();
  });

  it("binds the run-as application from metadata.labels.run-as", async () => {
    const { store, writes } = harness();
    const result = await reconcileAutomation({
      writes,
      entity: {
        metadata: { name: "notify", labels: { "run-as": "app-1" } },
        spec: spec as never,
      },
      logger,
    });
    expect(store.rows.get(result.entityId)?.runAs).toBe("app-1");
  });

  it("fills schema defaults (mode / concurrency_scope) from the spec", async () => {
    const { store, writes } = harness();
    const result = await reconcileAutomation({
      writes,
      // spec omits mode/concurrency_scope → defaults applied on parse.
      entity: {
        metadata: { name: "notify" },
        spec: {
          name: "x",
          triggers: [{ event: "incident.created" }],
          actions: [],
        } as never,
      },
      logger,
    });
    const definition = store.rows.get(result.entityId)?.definition;
    expect(definition?.mode).toBe("single");
    expect(definition?.concurrency_scope).toBe("automation");
  });
});

describe("deleteAutomationEntity", () => {
  it("deletes a GitOps-managed row", async () => {
    const { store, writes } = harness();
    const { entityId } = await reconcileAutomation({
      writes,
      entity: { metadata: { name: "notify" }, spec: spec as never },
      logger,
    });
    await deleteAutomationEntity({ writes, entityId, logger });
    expect(store.rows.has(entityId)).toBe(false);
  });

  it("leaves a row an operator took over (no gitops marker)", async () => {
    const { store, writes } = harness();
    const created = await store.create({
      name: "manual",
      status: "enabled",
      definition: spec as never,
      runAs: null,
    });
    await deleteAutomationEntity({ writes, entityId: created.id, logger });
    expect(store.rows.has(created.id)).toBe(true);
  });

  it("no-ops when no entityId is given", async () => {
    const { store, writes } = harness();
    await deleteAutomationEntity({ writes, logger });
    expect(store.calls).toEqual([]);
  });
});
