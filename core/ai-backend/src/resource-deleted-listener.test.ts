import { describe, expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { createResourceDeletedListener } from "./resource-deleted-listener";

type Memory = { id: string; scope: "system" | "user"; systemId: string | null };

/** In-memory memories with the contract of `store.deleteForSystem`: system-scoped rows only. */
function createMemories(initial: Memory[]) {
  let rows = [...initial];
  return {
    get rows() {
      return rows;
    },
    deleteForSystem: async ({ systemId }: { systemId: string }) => {
      const before = rows.length;
      rows = rows.filter((r) => !(r.scope === "system" && r.systemId === systemId));
      return before - rows.length;
    },
  };
}

describe("ai resourceDeleted listener", () => {
  it("removes exactly the system-scoped memories of the deleted ids", async () => {
    const memories = createMemories([
      { id: "m1", scope: "system", systemId: "gone" },
      { id: "m2", scope: "system", systemId: "gone" },
      { id: "m3", scope: "system", systemId: "kept" },
      { id: "m4", scope: "user", systemId: null },
    ]);
    const listener = createResourceDeletedListener({
      deleteForSystem: memories.deleteForSystem,
      logger: createMockLogger(),
    });

    await listener({ resourceType: "catalog.system", ids: ["gone"] });

    expect(memories.rows.map((r) => r.id)).toEqual(["m3", "m4"]);
  });

  it("is idempotent: a second identical delivery removes nothing more", async () => {
    const memories = createMemories([
      { id: "m1", scope: "system", systemId: "gone" },
      { id: "m2", scope: "system", systemId: "kept" },
    ]);
    const listener = createResourceDeletedListener({
      deleteForSystem: memories.deleteForSystem,
      logger: createMockLogger(),
    });
    const payload = { resourceType: "catalog.system", ids: ["gone"] };

    await listener(payload);
    await listener(payload);

    expect(memories.rows.map((r) => r.id)).toEqual(["m2"]);
  });
});
