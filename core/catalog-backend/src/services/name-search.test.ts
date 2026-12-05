import { describe, expect, it, mock } from "bun:test";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { withTransactionMock } from "@checkstack/test-utils-backend";
import type { SafeDatabase } from "@checkstack/backend-api";
import { EntityService, nameContains } from "./entity-service";
import * as schema from "../schema";

const dialect = new PgDialect();
const render = (cond: SQL) => dialect.sqlToQuery(cond);

/** Records the WHERE condition and LIMIT of the (single) table read. */
function makeChainDb(rows: Record<string, unknown[]>) {
  const seen: { table?: unknown; where?: SQL; limit?: number } = {};
  const tableName = (table: unknown): string => {
    if (table === schema.systems) return "systems";
    if (table === schema.groups) return "groups";
    if (table === schema.environments) return "environments";
    return "other";
  };
  const db = {
    select: mock(() => ({
      from: mock((table: unknown) => {
        const result = rows[tableName(table)] ?? [];
        const chain: Record<string, unknown> = {};
        const done = () => Promise.resolve(result);
        Object.assign(chain, {
          then: (
            resolve: (value: unknown[]) => unknown,
            reject: (reason: unknown) => unknown,
          ) => done().then(resolve, reject),
          where: (cond?: SQL) => {
            if (cond) {
              seen.table = table;
              seen.where = cond;
            }
            return chain;
          },
          orderBy: () => chain,
          limit: (n: number) => {
            seen.limit = n;
            return chain;
          },
        });
        return chain;
      }),
    })),
  };
  return {
    db: withTransactionMock(db) as unknown as SafeDatabase<typeof schema>,
    seen,
  };
}

describe("nameContains", () => {
  it("returns undefined for an empty or whitespace query", () => {
    expect(nameContains({ column: schema.systems.name, query: undefined })).toBe(
      undefined,
    );
    expect(nameContains({ column: schema.systems.name, query: "   " })).toBe(
      undefined,
    );
  });

  it("builds a case-insensitive ILIKE substring match", () => {
    const cond = nameContains({ column: schema.systems.name, query: " Pay " });
    const { sql, params } = render(cond as SQL);
    expect(sql).toContain("ILIKE");
    expect(params).toEqual(["%Pay%"]);
  });

  it("escapes LIKE wildcards so they match literally", () => {
    const cond = nameContains({ column: schema.systems.name, query: "100%_a" });
    expect(render(cond as SQL).params).toEqual(["%100\\%\\_a%"]);
  });
});

describe("EntityService name search", () => {
  it("getSystems without a query reads the table unfiltered", async () => {
    const { db, seen } = makeChainDb({ systems: [{ id: "s1" }] });
    const result = await new EntityService(db).getSystems();
    expect(result as unknown).toEqual([{ id: "s1" }]);
    expect(seen.where).toBeUndefined();
  });

  it("getSystems with a query filters in SQL", async () => {
    const { db, seen } = makeChainDb({ systems: [{ id: "s1" }] });
    await new EntityService(db).getSystems({ query: "pay" });
    expect(seen.table).toBe(schema.systems);
    expect(render(seen.where as SQL).params).toEqual(["%pay%"]);
  });

  it("getGroups pushes query and limit into SQL", async () => {
    const { db, seen } = makeChainDb({ groups: [], systemsGroups: [] });
    await new EntityService(db).getGroups({ query: "core", limit: 3 });
    expect(seen.table).toBe(schema.groups);
    expect(render(seen.where as SQL).params).toEqual(["%core%"]);
    expect(seen.limit).toBe(3);
  });

  it("getGroups without arguments applies no filter and no limit", async () => {
    const { db, seen } = makeChainDb({ groups: [], systemsGroups: [] });
    await new EntityService(db).getGroups();
    expect(seen.where).toBeUndefined();
    expect(seen.limit).toBeUndefined();
  });

  it("getEnvironments pushes query and limit into SQL", async () => {
    const { db, seen } = makeChainDb({
      environments: [],
      systemsEnvironments: [],
    });
    await new EntityService(db).getEnvironments({ query: "prod", limit: 2 });
    expect(seen.table).toBe(schema.environments);
    expect(render(seen.where as SQL).params).toEqual(["%prod%"]);
    expect(seen.limit).toBe(2);
  });

  it("getEnvironments with only a limit still caps in SQL", async () => {
    const { db, seen } = makeChainDb({
      environments: [],
      systemsEnvironments: [],
    });
    await new EntityService(db).getEnvironments({ limit: 5 });
    expect(seen.limit).toBe(5);
  });
});
