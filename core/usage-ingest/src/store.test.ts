import { beforeEach, describe, expect, it } from "bun:test";
import { createFakeD1, type FakeD1 } from "./fake-d1.test-utils";
import { installationUuid, makeReport } from "./fixtures";
import { readReportsInWindow, upsertReport } from "./store";

let db: FakeD1;
beforeEach(() => {
  db = createFakeD1();
});

const store = (n: number, day: string) => {
  const periodStart = `2026-12-${day}T00:00:00.000Z`;
  return upsertReport({
    db,
    report: makeReport({ installationId: installationUuid({ n }), periodStart }),
    periodStart,
    receivedAt: periodStart,
  });
};

/** The reports of the window as "installation number:day". */
async function read({ rows, characters }: { rows: number; characters: number }) {
  const found: string[] = [];
  for await (const row of readReportsInWindow({
    db,
    since: "2026-12-02T00:00:00.000Z",
    until: "2026-12-09T00:00:00.000Z",
    page: { rows, characters },
  })) {
    found.push(`${Number(row.installationId.slice(-12))}:${row.periodStart.slice(8, 10)}`);
  }
  return found;
}

describe("readReportsInWindow", () => {
  it("reads every report of the window once, sorted, whatever the page size", async () => {
    for (const day of ["08", "02", "01", "09", "05"]) {
      for (const n of [3, 1, 2]) await store(n, day);
    }
    const all = ["1:02", "1:05", "1:08", "2:02", "2:05", "2:08", "3:02", "3:05", "3:08"];
    expect(await read({ rows: 500, characters: 1_000_000 })).toEqual(all);
    expect(await read({ rows: 1, characters: 1_000_000 })).toEqual(all);
    expect(await read({ rows: 2, characters: 1_000_000 })).toEqual(all);
    // Pages limited by size, down to one report that alone is too large.
    expect(await read({ rows: 500, characters: 2000 })).toEqual(all);
    expect(await read({ rows: 500, characters: 1 })).toEqual(all);
  });

  it("holds no more than the page allows", async () => {
    for (let n = 1; n <= 6; n++) await store(n, "05");
    const sizes: number[] = [];
    const counting = {
      ...db,
      prepare: (query: string) => {
        const statement = db.prepare(query);
        return {
          ...statement,
          bind: (...values: unknown[]) => {
            const bound = statement.bind(...values);
            return {
              bind: bound.bind.bind(bound),
              run: bound.run.bind(bound),
              first: bound.first.bind(bound),
              all: async <T>() => {
                const page = await bound.all<T>();
                sizes.push(page.results.length);
                return page;
              },
            };
          },
          run: statement.run.bind(statement),
          first: statement.first.bind(statement),
          all: statement.all.bind(statement),
        };
      },
    };
    const length = JSON.stringify(makeReport({ installationId: installationUuid({ n: 1 }) })).length;
    let count = 0;
    for await (const _ of readReportsInWindow({
      db: counting,
      since: "2026-12-01T00:00:00.000Z",
      until: "2026-12-09T00:00:00.000Z",
      page: { rows: 100, characters: length * 2 + 1 },
    })) {
      count++;
    }
    expect(count).toBe(6);
    expect(sizes).toEqual([2, 2, 2, 0]);
  });
});
