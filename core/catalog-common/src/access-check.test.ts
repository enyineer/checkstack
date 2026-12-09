import { describe, expect, it } from "bun:test";
import type { InferClient } from "@checkstack/common";
import { assertCatalogResourcesReadable } from "./access-check";
import type { CatalogApi } from "./rpc-contract";

function fakeClient(
  groups: Array<{ id: string; systemIds: string[]; hiddenSystemCount?: number }>,
): InferClient<typeof CatalogApi> {
  const now = new Date();
  return {
    listGroups: async () =>
      groups.map((g) => ({
        ...g,
        name: g.id,
        sortOrder: 0,
        metadata: null,
        createdAt: now,
        updatedAt: now,
      })),
    getSystem: async ({ systemId }: { systemId: string }) => ({
      id: systemId,
      name: systemId,
      description: null,
      metadata: null,
      createdAt: now,
      updatedAt: now,
    }),
  } as unknown as InferClient<typeof CatalogApi>;
}

describe("assertCatalogResourcesReadable", () => {
  it("accepts a group whose members are all visible", async () => {
    await assertCatalogResourcesReadable({
      client: fakeClient([{ id: "g", systemIds: ["s"] }]),
      groupIds: ["g"],
    });
  });

  it("refuses a group with members hidden from the caller", () => {
    expect(
      assertCatalogResourcesReadable({
        client: fakeClient([{ id: "g", systemIds: ["s"], hiddenSystemCount: 1 }]),
        groupIds: ["g"],
      }),
    ).rejects.toThrow("groups you can access");
  });
});
