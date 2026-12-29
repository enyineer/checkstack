import { describe, expect, it } from "bun:test";
import { ACCESS_IDS_PER_CALL, listAccessibleInBatches } from "./access-id-batches";

const ids = (count: number) => Array.from({ length: count }, (_, i) => `s-${i}`);

describe("listAccessibleInBatches", () => {
  it("answers for more ids than one auth call accepts", async () => {
    const sizes: number[] = [];
    const accessible = await listAccessibleInBatches({
      objectIds: ids(1201),
      list: async (batch) => {
        if (batch.length > ACCESS_IDS_PER_CALL) throw new Error("BAD_REQUEST");
        sizes.push(batch.length);
        return batch;
      },
    });
    expect(accessible).toEqual(ids(1201));
    expect(sizes).toEqual([500, 500, 201]);
  });

  it("throws when one batch fails, never a shorter list", async () => {
    await expect(
      listAccessibleInBatches({
        objectIds: ids(501),
        list: async (batch) => {
          if (batch.length === 1) throw new Error("auth unreachable");
          return batch;
        },
      }),
    ).rejects.toThrow("auth unreachable");
  });
});
