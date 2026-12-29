import { describe, expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { trackSystemEnvironments } from "./system-environments";

type Props = Parameters<typeof trackSystemEnvironments>[0];

describe("trackSystemEnvironments", () => {
  function setup({
    resolve,
    onChanged,
  }: {
    resolve: () => Promise<Array<{ id: string }>>;
    onChanged?: () => Promise<void>;
  }) {
    let known: { systemId: string; environmentIds: string[] } | undefined;
    const changed: string[] = [];
    const written = async () => [{ systemId: "shop" }];
    const db = {
      select: () => ({ from: () => ({ where: async () => (known ? [known] : []) }) }),
      insert: () => ({
        values: (row: { systemId: string; environmentIds: string[] }) => {
          known = row;
          return { onConflictDoNothing: () => ({ returning: written }) };
        },
      }),
      update: () => ({
        set: ({ environmentIds }: { environmentIds: string[] }) => {
          known = { systemId: "shop", environmentIds };
          return { where: () => ({ returning: written }) };
        },
      }),
      delete: () => ({
        where: async () => {
          known = undefined;
        },
      }),
    } as unknown as Props["db"];
    const client = trackSystemEnvironments({
      client: { resolveSystemEnvironments: resolve, getSystem: async () => "system" } as unknown as Props["client"],
      db,
      logger: createMockLogger(),
      onChanged: async (systemId) => {
        changed.push(systemId);
        await onChanged?.();
      },
    });
    return { client, changed, known: () => known?.environmentIds };
  }

  it("remembers an answer and tells once that it differs", async () => {
    let environments = [{ id: "b" }, { id: "a" }];
    const { client, changed, known } = setup({ resolve: async () => environments });
    expect(await client.resolveSystemEnvironments({ systemId: "shop" })).toHaveLength(2);
    environments = [{ id: "a" }, { id: "b" }];
    await client.resolveSystemEnvironments({ systemId: "shop" });
    expect(changed).toEqual(["shop"]);
    environments = [];
    await client.resolveSystemEnvironments({ systemId: "shop" });
    expect(changed).toEqual(["shop", "shop"]);
    expect(known()).toEqual([]);
  });

  it("reports a change again when the reaction to it failed", async () => {
    let fails = true;
    const { client, changed } = setup({
      resolve: async () => [{ id: "a" }],
      onChanged: async () => {
        if (fails) throw new Error("queue unavailable");
      },
    });
    expect(await client.resolveSystemEnvironments({ systemId: "shop" })).toHaveLength(1);
    fails = false;
    await client.resolveSystemEnvironments({ systemId: "shop" });
    await client.resolveSystemEnvironments({ systemId: "shop" });
    expect(changed).toEqual(["shop", "shop"]);
  });

  it("learns nothing from a failed read, and passes everything else through", async () => {
    const { client, changed, known } = setup({
      resolve: async () => {
        throw new Error("catalog down");
      },
    });
    await expect(client.resolveSystemEnvironments({ systemId: "shop" })).rejects.toThrow("catalog down");
    expect(changed).toEqual([]);
    expect(known()).toBeUndefined();
    expect(await client.getSystem({ systemId: "shop" })).toBe("system" as never);
  });
});
