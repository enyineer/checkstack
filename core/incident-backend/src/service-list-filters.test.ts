import { describe, expect, it, mock } from "bun:test";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { IncidentService } from "./service";

interface Capture {
  where: SQL | undefined;
  orderBy: boolean;
  limit: number | undefined;
  offset: number | undefined;
}

/** Minimal select-chain mock that records the where / orderBy / limit it receives. */
function createCapturingDb() {
  const capture: Capture = { where: undefined, orderBy: false, limit: undefined, offset: undefined };
  const rows: unknown[] = [];
  const select = mock(() => {
    const limit = mock((n: number) => {
      capture.limit = n;
      const offset = mock((o: number) => {
        capture.offset = o;
        return Promise.resolve(rows);
      });
      return Object.assign(Promise.resolve(rows), { offset });
    });
    const orderBy = mock(() => {
      capture.orderBy = true;
      return Object.assign(Promise.resolve(rows), { limit });
    });
    const where = mock((condition?: SQL) => {
      capture.where = condition;
      return Object.assign(Promise.resolve(rows), { limit, orderBy });
    });
    return { from: () => Object.assign(Promise.resolve(rows), { where }) };
  });
  const transaction = mock((fn: (tx: { select: typeof select }) => unknown) =>
    Promise.resolve(fn({ select })),
  );
  return { db: { select, transaction } as never, capture };
}

const render = (condition: SQL | undefined) =>
  condition ? new PgDialect().sqlToQuery(condition) : undefined;

describe("IncidentService.listIncidents query and limit", () => {
  it("matches the title with a case-insensitive ILIKE in SQL", async () => {
    const { db, capture } = createCapturingDb();
    await new IncidentService(db as never, {} as never).listIncidents({ includeResolved: true, query: "  DB  " });
    const rendered = render(capture.where);
    expect(rendered?.sql).toContain("ilike");
    expect(rendered?.params).toContain("%DB%");
    // No limit requested: legacy unbounded behavior, no ordering/limit applied.
    expect(capture.orderBy).toBe(false);
    expect(capture.limit).toBeUndefined();
  });

  it("escapes LIKE wildcards so they match literally", async () => {
    const { db, capture } = createCapturingDb();
    await new IncidentService(db as never, {} as never).listIncidents({ includeResolved: true, query: "50%_x" });
    expect(render(capture.where)?.params).toContain("%50\\%\\_x%");
  });

  it("orders and limits in SQL when a limit is given", async () => {
    const { db, capture } = createCapturingDb();
    await new IncidentService(db as never, {} as never).listIncidents({ limit: 5 });
    expect(capture.orderBy).toBe(true);
    expect(capture.limit).toBe(5);
    expect(capture.offset).toBe(0);
  });

  it("adds no title predicate when query is omitted", async () => {
    const { db, capture } = createCapturingDb();
    await new IncidentService(db as never, {} as never).listIncidents({ includeResolved: true });
    expect(capture.where).toBeUndefined();
    expect(capture.limit).toBeUndefined();
  });
});

describe("IncidentService.listIncidentIds (id-only list for pagination)", () => {
  it("selects ids ordered newest first with the same filters as the list", async () => {
    const { db, capture } = createCapturingDb();
    await new IncidentService(db as never, {} as never).listIncidentIds({
      includeResolved: true,
      query: "db",
    });
    expect(capture.orderBy).toBe(true);
    // The whole match set is wanted: no SQL limit or offset.
    expect(capture.limit).toBeUndefined();
    expect(capture.offset).toBeUndefined();
    expect(render(capture.where)?.params).toContain("%db%");
  });

  it("hides finished rows by default and narrows by system with a subquery", async () => {
    const { db, capture } = createCapturingDb();
    await new IncidentService(db as never, {} as never).listIncidentIds({ systemId: "sys-1" });
    const rendered = render(capture.where);
    // The system narrowing is an `id in (subquery)` predicate (the mock db
    // stands in for the subquery), and finished rows are hidden by default.
    expect(rendered?.sql).toContain(" in ");
    expect(rendered?.sql).toContain("<>");
    expect(rendered?.params).toContain("resolved");
  });
});

describe("IncidentService.listIncidents with an ids filter", () => {
  it("loads only the given ids", async () => {
    const { db, capture } = createCapturingDb();
    await new IncidentService(db as never, {} as never).listIncidents({
      includeResolved: true,
      ids: ["a", "b"],
    });
    const rendered = render(capture.where);
    expect(rendered?.sql).toContain("in ($1, $2)");
    expect(rendered?.params).toEqual(["a", "b"]);
  });

  it("returns nothing for an empty id list without querying", async () => {
    const { db, capture } = createCapturingDb();
    const out = await new IncidentService(db as never, {} as never).listIncidents({ ids: [] });
    expect(out).toEqual([]);
    expect(capture.where).toBeUndefined();
  });
});
