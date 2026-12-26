import { describe, expect, it } from "bun:test";
import type { SafeDatabase } from "@checkstack/backend-api";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { createAutomationConnectionUsage } from "./connection-usage";
import type * as schema from "./schema";

describe("automations that use a connection", () => {
  it("are found by the id in their definition and named with a link", async () => {
    let where: SQL | undefined;
    const chain = {
      from: () => chain,
      where: (condition: SQL) => {
        where = condition;
        return Promise.resolve([{ id: "a1", name: "Open a ticket" }]);
      },
    };
    const usage = createAutomationConnectionUsage({
      db: { select: () => chain } as unknown as SafeDatabase<typeof schema>,
    });
    const uses = await usage.listUses({ connectionId: "c1" });
    expect(uses).toEqual([
      { objectId: "a1", objectName: "Open a ticket", href: expect.stringContaining("a1") },
    ]);
    // Quoted, so the id of another connection that starts alike is no match.
    expect(new PgDialect().sqlToQuery(where!).params).toEqual(['"c1"']);
  });
});
