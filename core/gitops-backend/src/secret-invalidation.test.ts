import { describe, expect, it } from "bun:test";
import type { SafeDatabase } from "@checkstack/backend-api";
import { invalidateProvenanceForSecret } from "./secret-invalidation";
import type * as schema from "./schema";

describe("invalidateProvenanceForSecret", () => {
  it("clears the sync hash of entities referencing the secret", async () => {
    const calls: { set?: unknown; where?: unknown } = {};
    const db = {
      update: () => ({
        set: (values: unknown) => {
          calls.set = values;
          return {
            where: async (condition: unknown) => {
              calls.where = condition;
            },
          };
        },
      }),
    } as unknown as SafeDatabase<typeof schema>;

    await invalidateProvenanceForSecret({ db, secretName: "DB_PASS" });

    expect(calls.set).toEqual({ lastSyncHash: "" });
    expect(calls.where).toBeDefined();
  });
});
