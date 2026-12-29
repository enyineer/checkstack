import { describe, expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { trackSystemEnvironments } from "./system-environments";

type Props = Parameters<typeof trackSystemEnvironments>[0];

describe("trackSystemEnvironments", () => {
  function setup({ resolve }: { resolve: () => Promise<Array<{ id: string }>> }) {
    let known: { systemId: string; environmentIds: string[] } | undefined;
    const changed: string[] = [];
    const db = {
      select: () => ({ from: () => ({ where: async () => (known ? [known] : []) }) }),
      insert: () => ({
        values: (row: { systemId: string; environmentIds: string[] }) => ({
          onConflictDoUpdate: async () => {
            known = row;
          },
        }),
      }),
    } as unknown as Props["db"];
    const client = trackSystemEnvironments({
      client: { resolveSystemEnvironments: resolve, getSystem: async () => "system" } as unknown as Props["client"],
      db,
      logger: createMockLogger(),
      onChanged: async (systemId) => {
        changed.push(systemId);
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
