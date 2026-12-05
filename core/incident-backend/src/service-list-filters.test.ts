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
