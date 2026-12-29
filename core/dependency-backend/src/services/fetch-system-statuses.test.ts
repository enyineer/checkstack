import { describe, expect, mock, test } from "bun:test";
import { MAX_BULK_SYSTEM_IDS } from "@checkstack/healthcheck-common";
import { createMockRpcClient } from "@checkstack/test-utils-backend";
import { CatalogApi } from "@checkstack/catalog-common";
import { buildSystemStatuses } from "./fetch-system-statuses";

const catalogClient = (ids: string[]) =>
  ({
    ...createMockRpcClient().forPlugin(CatalogApi),
    listSystems: mock(async () => ({
      systems: ids.map((id) => ({ id, name: `name-${id}` })),
    })),
  }) as unknown as Parameters<typeof buildSystemStatuses>[0]["catalogClient"];

describe("buildSystemStatuses", () => {
  test("a failed health read throws instead of reporting everything as healthy", async () => {
    await expect(
      buildSystemStatuses({
        systemIds: ["a"],
        catalogClient: catalogClient(["a"]),
        healthCheckClient: {
          getBulkSystemHealthMatrix: async () => {
            throw new Error("timeout");
          },
        },
      }),
    ).rejects.toThrow("timeout");
  });

  test("reads more systems than one call accepts in chunks", async () => {
    const ids = Array.from({ length: MAX_BULK_SYSTEM_IDS + 5 }, (_, i) => `s${i}`);
    const sizes: number[] = [];
    const statuses = await buildSystemStatuses({
      systemIds: ids,
      catalogClient: catalogClient(ids),
      healthCheckClient: {
        getBulkSystemHealthMatrix: async ({ systemIds }) => {
          sizes.push(systemIds.length);
          return {
            statuses: Object.fromEntries(
              systemIds.map((id) => [
                id,
                { status: "unhealthy", checkStatuses: [], environments: {} },
              ]),
            ),
          };
        },
      },
    });
    expect(sizes).toEqual([MAX_BULK_SYSTEM_IDS, 5]);
    expect(statuses.get(`s${MAX_BULK_SYSTEM_IDS + 4}`)?.status).toBe("down");
  });
});
