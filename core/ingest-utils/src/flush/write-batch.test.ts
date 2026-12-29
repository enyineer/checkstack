import { describe, expect, it } from "bun:test";
import { writeBatch } from "./write-batch";

const sqlError = (code: string) => Object.assign(new Error(code), { code });

/** A store that refuses some items the way PostgreSQL does. */
function store({ refuse }: { refuse: (item: number) => boolean }) {
  const stored: number[] = [];
  let writes = 0;
  return {
    stored,
    writes: () => writes,
    write: async (items: number[]) => {
      writes += 1;
      // As Drizzle throws it.
      if (items.some((item) => refuse(item))) {
        throw new Error("Failed query", { cause: sqlError("22P05") });
      }
      stored.push(...items);
      return items.length;
    },
  };
}

const items = Array.from({ length: 100 }, (_, index) => index);

describe("writeBatch", () => {
  it("writes once when nothing goes wrong", async () => {
    const { stored, write, writes } = store({ refuse: () => false });
    expect(await writeBatch({ items, write })).toEqual({ written: [100], dropped: [] });
    expect(stored).toEqual(items);
    expect(writes()).toBe(1);
  });

  it("loses only the items whose value is refused", async () => {
    const { stored, write } = store({ refuse: (item) => item === 7 || item === 80 });
    const { dropped } = await writeBatch({ items, write });
    expect(dropped).toEqual([7, 80]);
    expect(stored).toEqual(items.filter((item) => item !== 7 && item !== 80));
  });

  it("gives up a batch in which everything is refused", async () => {
    const { write, writes } = store({ refuse: () => true });
    const many = Array.from({ length: 5000 }, (_, index) => index);
    const { dropped } = await writeBatch({ items: many, write });
    expect(dropped).toHaveLength(5000);
    expect(writes()).toBeLessThanOrEqual(100);
  });

  it("repeats a write after an error that may pass", async () => {
    let failures = 2;
    const { written, dropped } = await writeBatch({
      items,
      retryDelaysMs: [0, 0],
      write: async (part) => {
        if (failures-- > 0) throw sqlError("40P01");
        return part.length;
      },
    });
    expect({ written, dropped }).toEqual({ written: [100], dropped: [] });
  });

  it("drops the batch when the error stays, and says why", async () => {
    let writes = 0;
    const error = new Error("Connection terminated");
    const outcome = await writeBatch({
      items,
      retryDelaysMs: [0, 0],
      write: async () => {
        writes += 1;
        throw error;
      },
    });
    expect(outcome).toEqual({ written: [], dropped: items, error });
    expect(writes).toBe(3);
  });

  it("does not repeat a write whose stream is gone", async () => {
    let writes = 0;
    await writeBatch({
      items,
      write: async () => {
        writes += 1;
        throw sqlError("23503");
      },
    });
    expect(writes).toBe(1);
  });
});
