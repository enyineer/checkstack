import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { entityKind, testPluginMetadata } from "@checkstack/common";
import {
  closeArtifactsForChange,
  lifecycleTypesByKind,
  lifecycleWorkerGroup,
  reconcileLifecycleArtifacts,
  subscribeArtifactLifecycle,
} from "./artifact-lifecycle";
import { defineArtifactType, type ArtifactLifecycle, type RegisteredArtifactType } from "@checkstack/automation-backend-api";
import { createArtifactTypeRegistry } from "./artifact-type-registry";
import { createInMemoryArtifactStore } from "./dispatch/test-fixtures";
import type { OnEntityChanged } from "@checkstack/automation-backend-api";

const incidentLifecycle: ArtifactLifecycle = {
  entityKind: entityKind("incident"),
  idField: "incidentId",
  description: "when the incident is resolved",
  isClosed: (state) => state === null || state.status === "resolved",
};

function registered(
  qualifiedId: string,
  lifecycle?: ArtifactLifecycle,
): RegisteredArtifactType {
  const [pluginId, id] = qualifiedId.split(".") as [string, string];
  const registry = createArtifactTypeRegistry();
  registry.register(
    defineArtifactType({ id, label: qualifiedId, schema: z.object({ incidentId: z.string() }) }),
    testPluginMetadata({ pluginId }),
  );
  const type = registry.getArtifactType(qualifiedId)!;
  return lifecycle ? { ...type, lifecycle } : type;
}

const incidentType = registered("incident.incident", incidentLifecycle);
const plainType = registered("automation.notification");

async function record({
  store,
  data,
  lifecycleEntity = null,
  artifactType = "incident.incident",
}: {
  store: ReturnType<typeof createInMemoryArtifactStore>["store"];
  data: Record<string, unknown>;
  lifecycleEntity?: string | null;
  artifactType?: string;
}) {
  return store.record({
    automationId: "auto-1",
    runId: "run-1",
    stepId: "step-1",
    actionId: "open_incident",
    artifactType,
    data,
    contextKey: null,
    key: null,
    lifecycleEntity,
  });
}

const silent = { debug() {}, info() {}, warn() {} };

describe("lifecycleTypesByKind", () => {
  it("groups only types that declare a lifecycle", () => {
    const byKind = lifecycleTypesByKind([incidentType, plainType]);
    expect([...byKind.keys()]).toEqual(["incident"]);
    expect(byKind.get("incident")?.map((t) => t.qualifiedId)).toEqual(["incident.incident"]);
  });
});

describe("closeArtifactsForChange", () => {
  const types = [...(lifecycleTypesByKind([incidentType]).get("incident") ?? [])];

  it("closes the open artifacts tracking an entity that reached a final state", async () => {
    const { store, artifacts } = createInMemoryArtifactStore();
    await record({ store, data: { incidentId: "i-1" }, lifecycleEntity: "incident:i-1" });
    await record({ store, data: { incidentId: "i-2" }, lifecycleEntity: "incident:i-2" });

    expect(
      await closeArtifactsForChange({
        change: { kind: "incident", id: "i-1", next: { status: "investigating" } },
        types,
        store,
      }),
    ).toBe(0);
    expect(
      await closeArtifactsForChange({
        change: { kind: "incident", id: "i-1", next: { status: "resolved" } },
        types,
        store,
      }),
    ).toBe(1);
    expect(artifacts.map((a) => a.closedAt !== null)).toEqual([true, false]);
    // A deleted entity (tombstone) closes too.
    expect(
      await closeArtifactsForChange({
        change: { kind: "incident", id: "i-2", next: null },
        types,
        store,
      }),
    ).toBe(1);
  });

  it("ignores changes of another kind", async () => {
    const { store } = createInMemoryArtifactStore();
    await record({ store, data: { incidentId: "i-1" }, lifecycleEntity: "incident:i-1" });
    expect(
      await closeArtifactsForChange({
        change: { kind: "maintenance", id: "i-1", next: null },
        types,
        store,
      }),
    ).toBe(0);
  });
});

describe("subscribeArtifactLifecycle", () => {
  it("subscribes one work-queue consumer per tracked kind", () => {
    const subscriptions: Array<Parameters<OnEntityChanged>[0]> = [];
    const onEntityChanged: OnEntityChanged = (input) => {
      subscriptions.push(input);
      return async () => {};
    };
    const { store } = createInMemoryArtifactStore();
    const handles = subscribeArtifactLifecycle({
      types: [incidentType, plainType],
      onEntityChanged,
      store,
      logger: silent,
    });
    expect(handles).toHaveLength(1);
    expect(subscriptions.map((s) => [s.kind, s.delivery])).toEqual([
      ["incident", { mode: "work-queue", workerGroup: lifecycleWorkerGroup("incident"), staleAfterSeconds: "never" }],
    ]);
  });
});

describe("reconcileLifecycleArtifacts", () => {
  it("backfills markers and closes every open artifact whose entity is already done", async () => {
    const { store, artifacts } = createInMemoryArtifactStore();
    // Recorded before the marker existed.
    await record({ store, data: { incidentId: "i-old-resolved" } });
    await record({ store, data: { incidentId: "i-old-open" } });
    // Marked, but its resolve happened while no pod was subscribed.
    await record({ store, data: { incidentId: "i-missed" }, lifecycleEntity: "incident:i-missed" });
    // Deleted entirely.
    await record({ store, data: { incidentId: "i-gone" }, lifecycleEntity: "incident:i-gone" });

    const reads: string[][] = [];
    const closed = await reconcileLifecycleArtifacts({
      types: [incidentType, plainType],
      store,
      resolverFor: (kind) =>
        kind === "incident"
          ? async (ids) => {
              reads.push([...ids]);
              const states: Record<string, Record<string, unknown>> = {
                "i-old-resolved": { status: "resolved" },
                "i-old-open": { status: "investigating" },
                "i-missed": { status: "resolved" },
              };
              return Object.fromEntries(ids.filter((id) => states[id]).map((id) => [id, states[id]!]));
            }
          : undefined,
      logger: silent,
    });

    expect(closed).toBe(3);
    expect(artifacts.map((a) => [a.data.incidentId, a.lifecycleEntity, a.closedAt !== null])).toEqual([
      ["i-old-resolved", "incident:i-old-resolved", true],
      ["i-old-open", "incident:i-old-open", false],
      ["i-missed", "incident:i-missed", true],
      ["i-gone", "incident:i-gone", true],
    ]);
    expect(reads).toHaveLength(1);
  });

  it("fails open per type: an error leaves artifacts open for the next boot", async () => {
    const { store, artifacts } = createInMemoryArtifactStore();
    await record({ store, data: { incidentId: "i-1" }, lifecycleEntity: "incident:i-1" });
    const warnings: string[] = [];
    const closed = await reconcileLifecycleArtifacts({
      types: [incidentType],
      store,
      resolverFor: () => async () => {
        throw new Error("incident read failed");
      },
      logger: { ...silent, warn: (message: string) => warnings.push(message) },
    });
    expect(closed).toBe(0);
    expect(artifacts[0]?.closedAt).toBeNull();
    expect(warnings[0]).toContain("retrying next boot");
  });
});
