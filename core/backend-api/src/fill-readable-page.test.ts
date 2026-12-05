import { describe, expect, it } from "bun:test";
import { fillReadablePage } from "./fill-readable-page";

const rows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `r${i}` }));

const source = ({ all }: { all: { id: string }[] }) => {
  const calls: Array<{ offset: number; size: number }> = [];
  return {
    calls,
    fetchBatch: ({ offset, size }: { offset: number; size: number }) => {
      calls.push({ offset, size });
      return Promise.resolve(all.slice(offset, offset + size));
    },
  };
};

describe("fillReadablePage", () => {
  it("fills across batches, preserving order", async () => {
    const src = source({ all: rows(300) });
    // Only every 10th row is readable.
    const out = await fillReadablePage({
      limit: 20,
      fetchBatch: src.fetchBatch,
      filterReadableIds: ({ ids }) =>
        Promise.resolve(ids.filter((id) => Number(id.slice(1)) % 10 === 0)),
    });
    expect(out.map((r) => r.id)).toEqual(
      Array.from({ length: 20 }, (_, i) => `r${i * 10}`),
    );
    expect(src.calls.length).toBeGreaterThan(1);
  });

  it("stops after one batch when it already has limit rows", async () => {
    const src = source({ all: rows(500) });
    const out = await fillReadablePage({
      limit: 5,
      fetchBatch: src.fetchBatch,
      filterReadableIds: ({ ids }) => Promise.resolve(ids),
    });
    expect(out.map((r) => r.id)).toEqual(["r0", "r1", "r2", "r3", "r4"]);
    expect(src.calls).toEqual([{ offset: 0, size: 50 }]);
  });

  it("stops on a short batch", async () => {
    const src = source({ all: rows(30) });
    const out = await fillReadablePage({
      limit: 20,
      fetchBatch: src.fetchBatch,
      filterReadableIds: ({ ids }) => Promise.resolve(ids.slice(0, 2)),
    });
    expect(out).toHaveLength(2);
    expect(src.calls).toHaveLength(1);
  });

  it("respects the scan cap", async () => {
    const src = source({ all: rows(10_000) });
    const out = await fillReadablePage({
      limit: 10,
      fetchBatch: src.fetchBatch,
      filterReadableIds: () => Promise.resolve([]),
      maxScanned: 120,
    });
    expect(out).toEqual([]);
    expect(src.calls.reduce((sum, c) => sum + c.size, 0)).toBe(120);
  });

  it("never returns an id the filter rejected", async () => {
    const src = source({ all: rows(200) });
    const rejected = new Set(["r1", "r3", "r5"]);
    const out = await fillReadablePage({
      limit: 100,
      fetchBatch: src.fetchBatch,
      filterReadableIds: ({ ids }) =>
        Promise.resolve(ids.filter((id) => !rejected.has(id))),
    });
    for (const row of out) expect(rejected.has(row.id)).toBe(false);
    expect(out).toHaveLength(100);
  });

  it("returns [] for a non-positive limit without fetching", async () => {
    const src = source({ all: rows(5) });
    const out = await fillReadablePage({
      limit: 0,
      fetchBatch: src.fetchBatch,
      filterReadableIds: ({ ids }) => Promise.resolve(ids),
    });
    expect(out).toEqual([]);
    expect(src.calls).toEqual([]);
  });
});
