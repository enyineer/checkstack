import { describe, expect, it, mock } from "bun:test";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import type { ReadScope } from "@checkstack/common";
import { MaintenanceService } from "./service";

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

describe("MaintenanceService.listMaintenances query and limit", () => {
  it("matches the title with a case-insensitive ILIKE in SQL", async () => {
    const { db, capture } = createCapturingDb();
    await new MaintenanceService(db as never).listMaintenances({ includeCompleted: true, query: "  DB  " });
    const rendered = render(capture.where);
    expect(rendered?.sql).toContain("ilike");
    expect(rendered?.params).toContain("%DB%");
    // No limit requested: legacy unbounded behavior, no ordering/limit applied.
    expect(capture.orderBy).toBe(false);
    expect(capture.limit).toBeUndefined();
  });

  it("escapes LIKE wildcards so they match literally", async () => {
    const { db, capture } = createCapturingDb();
    await new MaintenanceService(db as never).listMaintenances({ includeCompleted: true, query: "50%_x" });
    expect(render(capture.where)?.params).toContain("%50\\%\\_x%");
  });

  it("orders and limits in SQL when a limit is given", async () => {
    const { db, capture } = createCapturingDb();
    await new MaintenanceService(db as never).listMaintenances({ limit: 5 });
    expect(capture.orderBy).toBe(true);
    expect(capture.limit).toBe(5);
    expect(capture.offset).toBe(0);
  });

  it("adds no title predicate when query is omitted", async () => {
    const { db, capture } = createCapturingDb();
    await new MaintenanceService(db as never).listMaintenances({ includeCompleted: true });
    expect(capture.where).toBeUndefined();
    expect(capture.limit).toBeUndefined();
  });
});

const everyone: ReadScope = { kind: "all", except: [] };

describe("MaintenanceService.listMaintenancePage (scope is part of the query)", () => {
  it("applies the filters with no read restriction for an unrestricted scope", async () => {
    const { db, capture } = createCapturingDb();
    const page = await new MaintenanceService(db as never).listMaintenancePage({
      filters: { includeCompleted: true, query: "db" },
      scope: everyone,
      limit: 10,
      offset: 0,
    });
    expect(page).toEqual({ items: [], total: 0 });
    const rendered = render(capture.where);
    expect(rendered?.params).toContain("%db%");
    expect(rendered?.sql).not.toContain("false");
  });

  it("restricts to the granted ids BEFORE limit/offset for a team-grant scope", async () => {
    const { db, capture } = createCapturingDb();
    await new MaintenanceService(db as never).listMaintenancePage({
      filters: { includeCompleted: true },
      scope: { kind: "ids", ids: ["a", "b"] },
      limit: 10,
      offset: 0,
    });
    const rendered = render(capture.where);
    expect(rendered?.sql).toContain("in ($1, $2)");
    expect(rendered?.params).toEqual(["a", "b"]);
  });

  it("narrows to the asked ids", async () => {
    const { db, capture } = createCapturingDb();
    await new MaintenanceService(db as never).listMaintenancePage({
      filters: { includeCompleted: true, ids: ["a", "b"] },
      scope: everyone,
      limit: 10,
      offset: 0,
    });
    expect(render(capture.where)?.params).toEqual(["a", "b"]);
  });

  it("matches nothing for an empty scope (a caller with no grants)", async () => {
    const { db, capture } = createCapturingDb();
    await new MaintenanceService(db as never).listMaintenancePage({
      filters: { includeCompleted: true },
      scope: { kind: "ids", ids: [] },
      limit: 10,
      offset: 0,
    });
    expect(render(capture.where)?.sql).toContain("false");
  });

  it("hides finished rows by default and narrows by system with a subquery", async () => {
    const { db, capture } = createCapturingDb();
    await new MaintenanceService(db as never).listMaintenancePage({
      filters: { systemId: "sys-1" },
      scope: everyone,
      limit: 10,
      offset: 0,
    });
    const rendered = render(capture.where);
    // Hidden by EFFECTIVE status: stored completed OR an elapsed open window.
    expect(rendered?.sql).toContain("not (");
    expect(rendered?.params).toContain("completed");
    expect(rendered?.params).toContain("in_progress");
  });
});

describe("MaintenanceService.listMaintenances with an ids filter", () => {
  it("loads only the given ids", async () => {
    const { db, capture } = createCapturingDb();
    await new MaintenanceService(db as never).listMaintenances({
      includeCompleted: true,
      ids: ["a", "b"],
    });
    const rendered = render(capture.where);
    expect(rendered?.sql).toContain("in ($1, $2)");
    expect(rendered?.params).toEqual(["a", "b"]);
  });

  it("returns nothing for an empty id list without querying", async () => {
    const { db, capture } = createCapturingDb();
    const out = await new MaintenanceService(db as never).listMaintenances({ ids: [] });
    expect(out).toEqual([]);
    expect(capture.where).toBeUndefined();
  });
});
