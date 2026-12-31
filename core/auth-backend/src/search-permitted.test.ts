import { describe, expect, it, mock } from "bun:test";
import { searchPermitted } from "./search-permitted";

const items = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ id: `r-${index}`, name: `Item ${index}` }));
const setup = ({ count, allowed }: { count: number; allowed: (id: string) => boolean }) => ({
  search: mock(async (limit: number) => ({ items: items(count).slice(0, limit) })),
  permit: mock(async (ids: string[]) => ids.filter((id) => allowed(id))),
});

describe("searchPermitted", () => {
  it("looks further until the page is full", async () => {
    const source = setup({ count: 1200, allowed: (id) => Number(id.slice(2)) >= 700 });
    const found = await searchPermitted({ ...source, limit: 20 });
    expect(found.map(({ id }) => id)).toEqual(items(720).slice(700).map(({ id }) => id));
    // Every id is asked about once, never more than 500 at a time.
    const asked = source.permit.mock.calls.flatMap(([ids]) => ids);
    expect(new Set(asked).size).toBe(asked.length);
    expect(Math.max(...source.permit.mock.calls.map(([ids]) => ids.length))).toBeLessThanOrEqual(500);
  });

  it("stops after one search when the page is full or there is no more", async () => {
    const full = setup({ count: 1000, allowed: () => true });
    expect(await searchPermitted({ ...full, limit: 20 })).toHaveLength(20);
    expect(full.search).toHaveBeenCalledTimes(1);

    const small = setup({ count: 10, allowed: () => false });
    expect(await searchPermitted({ ...small, limit: 20 })).toEqual([]);
    expect(small.search).toHaveBeenCalledTimes(1);
  });

  it("looks as far as the resource picker does", async () => {
    const late = setup({ count: 20_000, allowed: (id) => id === "r-9000" });
    expect(await searchPermitted({ ...late, limit: 20 })).toHaveLength(1);
  });

  it("is bounded, also for a search that caps the limit itself", async () => {
    const huge = setup({ count: 100_000, allowed: () => false });
    expect(await searchPermitted({ ...huge, limit: 20 })).toEqual([]);
    expect(huge.search).toHaveBeenCalledTimes(4);

    const capped = {
      search: mock(async () => ({ items: items(50) })),
      permit: mock(async () => []),
    };
    expect(await searchPermitted({ ...capped, limit: 20 })).toEqual([]);
    expect(capped.permit).toHaveBeenCalledTimes(1);
  });
});
