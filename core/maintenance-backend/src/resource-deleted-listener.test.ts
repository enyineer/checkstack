import { describe, expect, it } from "bun:test";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { createSystemDeletedCleanup } from "./system-deleted-cleanup";
import { createResourceDeletedListener } from "./resource-deleted-listener";

/** In-memory windows -> targeted systems, with the service's `removeSystemAssociations` contract. */
function createWindows(initial: Record<string, string[]>) {
  const windows = new Map(Object.entries(initial));
  const changes: Array<{ maintenanceId: string; systemIds: string[] }> = [];
  const onSystemDeleted = createSystemDeletedCleanup({
    service: {
      removeSystemAssociations: async (systemId: string) => {
        const affected: string[] = [];
        for (const [id, systems] of windows) {
          if (systems.includes(systemId)) {
            windows.set(
              id,
              systems.filter((s) => s !== systemId),
            );
            affected.push(id);
          }
        }
        return affected;
      },
    },
    onWindowChanged: async ({ maintenanceId, systemIds }) => {
      changes.push({ maintenanceId, systemIds });
    },
  });
  return { windows, changes, onSystemDeleted };
}

describe("maintenance resourceDeleted listener", () => {
  it("removes exactly the deleted systems from the windows that targeted them", async () => {
    const w = createWindows({
      m1: ["s1", "s2"],
      m2: ["s2", "s3"],
      m3: ["s3"],
    });
    const listener = createResourceDeletedListener({
      onSystemDeleted: w.onSystemDeleted,
      logger: createMockLogger(),
    });

    await listener({ resourceType: catalogResourceTypes.system, ids: ["s1", "s2"] });

    expect(Object.fromEntries(w.windows)).toEqual({
      m1: [],
      m2: ["s3"],
      m3: ["s3"],
    });
    expect(w.changes.map((c) => c.maintenanceId).toSorted()).toEqual([
      "m1",
      "m1",
      "m2",
    ]);
  });

  it("ignores group and environment deletions and foreign resource types", async () => {
    const w = createWindows({ m1: ["x"] });
    const listener = createResourceDeletedListener({
      onSystemDeleted: w.onSystemDeleted,
      logger: createMockLogger(),
    });

    await listener({ resourceType: catalogResourceTypes.group, ids: ["x"] });
    await listener({ resourceType: catalogResourceTypes.environment, ids: ["x"] });
    await listener({ resourceType: "other.thing", ids: ["x"] });

    expect(Object.fromEntries(w.windows)).toEqual({ m1: ["x"] });
    expect(w.changes).toEqual([]);
  });

  it("is idempotent: a second identical delivery changes and announces nothing", async () => {
    const w = createWindows({ m1: ["s1", "s2"] });
    const listener = createResourceDeletedListener({
      onSystemDeleted: w.onSystemDeleted,
      logger: createMockLogger(),
    });
    const payload = { resourceType: catalogResourceTypes.system, ids: ["s1"] };

    await listener(payload);
    const changesAfterFirst = w.changes.length;
    await listener(payload);

    expect(Object.fromEntries(w.windows)).toEqual({ m1: ["s2"] });
    expect(w.changes).toHaveLength(changesAfterFirst);
  });
});
