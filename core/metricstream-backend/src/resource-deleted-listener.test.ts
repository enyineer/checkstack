import { describe, expect, it, mock } from "bun:test";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { createMockLogger } from "@checkstack/test-utils-backend";
import {
  createResourceDeletedListener,
  createSystemDeletedHandler,
} from "./resource-deleted-listener";

/**
 * The listener only DELEGATES the cleanup. The `updated` lifecycle event of every
 * stream it changed is recorded by `clearDeletedEnvironment` /
 * `removeLinksForSystem` inside the cleanup's own transaction (asserted in
 * `lifecycle-tx.test.ts`), so the listener emits nothing itself.
 */

/** In-memory stand-in for the streams table: same contract as `clearDeletedEnvironment`. */
function createStreams(rows: Array<{ id: string; environmentId: string | null }>) {
  return {
    rows,
    clearEnvironment: async ({ environmentId }: { environmentId: string }) => {
      const cleared: string[] = [];
      for (const row of rows) {
        if (row.environmentId === environmentId) {
          row.environmentId = null;
          cleared.push(row.id);
        }
      }
      return cleared;
    },
  };
}

describe("metricstream resourceDeleted listener", () => {
  it("clears exactly the streams of the deleted environments and leaves the rest", async () => {
    const streams = createStreams([
      { id: "a", environmentId: "env-1" },
      { id: "b", environmentId: "env-2" },
      { id: "c", environmentId: "env-3" },
      { id: "d", environmentId: null },
    ]);
    const listener = createResourceDeletedListener({
      clearEnvironment: streams.clearEnvironment,
      logger: createMockLogger(),
    });

    await listener({
      resourceType: catalogResourceTypes.environment,
      ids: ["env-1", "env-2"],
    });

    expect(streams.rows).toEqual([
      { id: "a", environmentId: null },
      { id: "b", environmentId: null },
      { id: "c", environmentId: "env-3" },
      { id: "d", environmentId: null },
    ]);
  });

  it("ignores every resource type other than a catalog environment", async () => {
    const streams = createStreams([{ id: "a", environmentId: "env-1" }]);
    const clearEnvironment = mock(streams.clearEnvironment);
    const listener = createResourceDeletedListener({
      clearEnvironment,
      logger: createMockLogger(),
    });

    await listener({ resourceType: catalogResourceTypes.system, ids: ["env-1"] });
    await listener({ resourceType: catalogResourceTypes.group, ids: ["env-1"] });
    await listener({ resourceType: "other.thing", ids: ["env-1"] });

    expect(clearEnvironment).not.toHaveBeenCalled();
    expect(streams.rows).toEqual([{ id: "a", environmentId: "env-1" }]);
  });

  it("is idempotent: the same delivery twice changes nothing the second time", async () => {
    const streams = createStreams([
      { id: "a", environmentId: "env-1" },
      { id: "b", environmentId: "env-2" },
    ]);
    const listener = createResourceDeletedListener({
      clearEnvironment: streams.clearEnvironment,
      logger: createMockLogger(),
    });
    const payload = { resourceType: catalogResourceTypes.environment, ids: ["env-1"] };

    await listener(payload);
    const afterFirst = structuredClone(streams.rows);
    await listener(payload);

    expect(streams.rows).toEqual(afterFirst);
    expect(streams.rows).toEqual([
      { id: "a", environmentId: null },
      { id: "b", environmentId: "env-2" },
    ]);
  });

  it("lets a failing cleanup surface (the delivery is retried)", async () => {
    const listener = createResourceDeletedListener({
      clearEnvironment: async () => {
        throw new Error("db down");
      },
      logger: createMockLogger(),
    });

    await expect(
      listener({ resourceType: catalogResourceTypes.environment, ids: ["env-1"] }),
    ).rejects.toThrow("db down");
  });
});

describe("metricstream system deleted handler", () => {
  it("removes the links of the deleted system", async () => {
    const removeSystemLinks = mock(async () => ["s1", "s2"]);
    const handler = createSystemDeletedHandler({
      removeSystemLinks,
      logger: createMockLogger(),
    });

    await handler({ systemId: "sys-1" });

    expect(removeSystemLinks).toHaveBeenCalledWith({ systemId: "sys-1" });
  });

  it("lets a failing cleanup surface (the delivery is retried)", async () => {
    const handler = createSystemDeletedHandler({
      removeSystemLinks: async () => {
        throw new Error("db down");
      },
      logger: createMockLogger(),
    });

    await expect(handler({ systemId: "sys-1" })).rejects.toThrow("db down");
  });
});
