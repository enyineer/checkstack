import { describe, expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { createResourceDeletedListener } from "./resource-deleted-listener";

/** In-memory problems with the contract of `store.deleteForSystem`. */
function createProblems(initial: Array<{ id: string; systemId: string }>) {
  let rows = [...initial];
  return {
    get rows() {
      return rows;
    },
    deleteForSystem: async ({ systemId }: { systemId: string }) => {
      const before = rows.length;
      rows = rows.filter((r) => r.systemId !== systemId);
      return before - rows.length;
    },
  };
}

describe("problems resourceDeleted listener", () => {
  it("removes exactly the problems of the deleted ids", async () => {
    const problems = createProblems([
      { id: "p1", systemId: "s1" },
      { id: "p2", systemId: "s1" },
      { id: "p3", systemId: "s2" },
      { id: "p4", systemId: "s3" },
    ]);
    const listener = createResourceDeletedListener({
      deleteForSystem: problems.deleteForSystem,
      logger: createMockLogger(),
    });

    await listener({ resourceType: "catalog.system", ids: ["s1", "s2"] });

    expect(problems.rows).toEqual([{ id: "p4", systemId: "s3" }]);
  });

  it("is idempotent: a second identical delivery removes nothing more", async () => {
    const problems = createProblems([
      { id: "p1", systemId: "s1" },
      { id: "p2", systemId: "s2" },
    ]);
    const listener = createResourceDeletedListener({
      deleteForSystem: problems.deleteForSystem,
      logger: createMockLogger(),
    });
    const payload = { resourceType: "catalog.system", ids: ["s1"] };

    await listener(payload);
    await listener(payload);

    expect(problems.rows).toEqual([{ id: "p2", systemId: "s2" }]);
  });

  it("rethrows a failed removal so the work queue retries the delivery", async () => {
    const listener = createResourceDeletedListener({
      deleteForSystem: async () => {
        throw new Error("db down");
      },
      logger: createMockLogger(),
    });

    await expect(
      listener({ resourceType: "catalog.system", ids: ["s1"] }),
    ).rejects.toThrow("db down");
  });
});
