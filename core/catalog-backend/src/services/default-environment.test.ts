import { describe, expect, it, mock } from "bun:test";
import type { SafeDatabase } from "@checkstack/backend-api";
import { withTransactionMock } from "@checkstack/test-utils-backend";
import { EntityService } from "./entity-service";
import * as schema from "../schema";

/**
 * Records the write sequence of `setDefaultEnvironment` against a mock db.
 * The ORDER is the point: the old default must be cleared BEFORE the new one
 * is flagged, or the `environments_single_default` partial unique index would
 * see two `true` rows inside the transaction. The real-Postgres behaviour is
 * pinned in `entity-service.it.test.ts`.
 */
function makeDb({
  existingIds,
  previousDefaults = [],
}: {
  existingIds: string[];
  previousDefaults?: Array<{ id: string }>;
}) {
  const writes: Array<{ set: unknown }> = [];
  const db = {
    select: mock(() => ({
      from: mock(() => ({
        where: mock(() =>
          Promise.resolve(existingIds.map((id) => ({ id }))),
        ),
      })),
    })),
    update: mock((table: unknown) => {
      expect(table).toBe(schema.environments);
      return {
        set: mock((set: unknown) => ({
          where: mock(() => {
            writes.push({ set });
            return Object.assign(Promise.resolve(), {
              returning: () => Promise.resolve(previousDefaults),
            });
          }),
        })),
      };
    }),
  };
  const withTx = withTransactionMock(db);
  return {
    // Test-only mock; casting to the full drizzle db type is unavoidable.
    service: new EntityService(
      withTx as unknown as SafeDatabase<typeof schema>,
    ),
    writes,
    db,
  };
}

describe("EntityService.setDefaultEnvironment", () => {
  it("clears the old default, then flags the new one", async () => {
    const { service, writes } = makeDb({
      existingIds: ["env-1"],
      previousDefaults: [{ id: "env-0" }],
    });
    const result = await service.setDefaultEnvironment({
      environmentId: "env-1",
    });
    expect(result).toEqual({
      found: true,
      defaultEnvironmentId: "env-1",
      changedIds: ["env-0", "env-1"],
    });
    expect(writes).toEqual([
      { set: { isDefault: false } },
      { set: { isDefault: true } },
    ]);
  });

  it("clearing (null) only unsets the flag and skips the existence check", async () => {
    const { service, writes, db } = makeDb({ existingIds: [] });
    const result = await service.setDefaultEnvironment({ environmentId: null });
    expect(result).toEqual({
      found: true,
      defaultEnvironmentId: null,
      changedIds: [],
    });
    expect(writes).toEqual([{ set: { isDefault: false } }]);
    expect(db.select).not.toHaveBeenCalled();
  });

  it("writes nothing and reports not found for an unknown id", async () => {
    const { service, writes } = makeDb({ existingIds: [] });
    const result = await service.setDefaultEnvironment({
      environmentId: "missing",
    });
    expect(result).toEqual({
      found: false,
      defaultEnvironmentId: null,
      changedIds: [],
    });
    expect(writes).toEqual([]);
  });
});
