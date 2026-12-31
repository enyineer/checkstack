import { describe, expect, it } from "bun:test";
import type { InferClient } from "@checkstack/common";
import {
  assertCatalogResourcesReadable,
  listUnreadableCatalogResources,
} from "./access-check";
import type { CatalogApi } from "./rpc-contract";

function fakeClient({
  groups,
  readableSystems = ["s"],
  forbidden = false,
}: {
  groups: Array<{ id: string; systemIds: string[]; hiddenSystemCount?: number }>;
  readableSystems?: string[];
  forbidden?: boolean;
}): InferClient<typeof CatalogApi> {
  const now = new Date();
  const refuse = () =>
    Promise.reject(Object.assign(new Error("no"), { code: "FORBIDDEN" }));
  return {
    listGroups: async () =>
      forbidden
        ? refuse()
        : groups.map((g) => ({
            ...g,
            name: g.id,
            sortOrder: 0,
            metadata: null,
            createdAt: now,
            updatedAt: now,
          })),
    listSystems: async () =>
      forbidden
        ? refuse()
        : {
            systems: readableSystems.map((id) => ({
              id,
              name: id,
              description: null,
              metadata: null,
              createdAt: now,
              updatedAt: now,
            })),
          },
  } as unknown as InferClient<typeof CatalogApi>;
}

describe("assertCatalogResourcesReadable", () => {
  it("accepts a group whose members are all visible", async () => {
    await assertCatalogResourcesReadable({
      client: fakeClient({ groups: [{ id: "g", systemIds: ["s"] }] }),
      groupIds: ["g"],
    });
  });

  it("refuses a group with members hidden from the caller", async () => {
    await expect(
      assertCatalogResourcesReadable({
        client: fakeClient({
          groups: [{ id: "g", systemIds: ["s"], hiddenSystemCount: 1 }],
        }),
        groupIds: ["g"],
      }),
    ).rejects.toThrow("groups you can access");
  });

  it("refuses a system outside the caller's read scope", async () => {
    await expect(
      assertCatalogResourcesReadable({
        client: fakeClient({ groups: [] }),
        systemIds: ["s", "other"],
      }),
    ).rejects.toThrow("systems you can access");
  });
});

describe("listUnreadableCatalogResources", () => {
  it("lists every unreadable id at once", async () => {
    const result = await listUnreadableCatalogResources({
      client: fakeClient({
        groups: [
          { id: "g_ok", systemIds: ["s"] },
          { id: "g_hidden", systemIds: ["s"], hiddenSystemCount: 2 },
        ],
      }),
      systemIds: ["s", "x", "y"],
      groupIds: ["g_ok", "g_hidden", "g_missing"],
    });
    expect(result).toEqual({
      systemIds: ["x", "y"],
      groupIds: ["g_hidden", "g_missing"],
    });
  });

  it("treats a caller without the read rule as reading nothing", async () => {
    const result = await listUnreadableCatalogResources({
      client: fakeClient({ groups: [], forbidden: true }),
      systemIds: ["s"],
      groupIds: ["g"],
    });
    expect(result).toEqual({ systemIds: ["s"], groupIds: ["g"] });
  });

  it("makes no read when nothing is asked", async () => {
    const result = await listUnreadableCatalogResources({
      client: {} as InferClient<typeof CatalogApi>,
    });
    expect(result).toEqual({ systemIds: [], groupIds: [] });
  });
});
