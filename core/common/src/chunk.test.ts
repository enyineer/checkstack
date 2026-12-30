import { describe, expect, it } from "bun:test";
import { chunk, runBulkAction } from "./chunk";

/** The most ids one bulk procedure call accepts. */
const BULK_ID_LIMIT = 200;

const ids = Array.from({ length: 350 }, (_, index) => `id-${index}`);
const done = async (batch: string[]) => {
  if (batch.length > BULK_ID_LIMIT) throw new Error("too many ids");
  return { results: batch.map((id) => ({ id, status: "deleted" })) };
};

describe("chunk", () => {
  it("keeps order and leaves nothing out", () => {
    expect(chunk({ items: [1, 2, 3], size: 2 })).toEqual([[1, 2], [3]]);
    expect(chunk({ items: [], size: 2 })).toEqual([]);
  });
});

describe("runBulkAction", () => {
  it("sends a large selection in several calls and merges the results", async () => {
    const { results } = await runBulkAction({ ids, run: done });
    expect(results.map((result) => result.id)).toEqual(ids);
  });

  it("reports the ids of a later failed call and throws when the first fails", async () => {
    let calls = 0;
    const { results } = await runBulkAction({
      ids,
      run: async (batch) => {
        if (calls++ > 0) throw new Error("down");
        return done(batch);
      },
    });
    expect(results.filter((result) => result.status === "error")).toHaveLength(150);
    await expect(
      runBulkAction({
        ids,
        run: async () => {
          throw new Error("down");
        },
      }),
    ).rejects.toThrow("down");
  });
});
