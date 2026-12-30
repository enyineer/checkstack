import { describe, it, expect, mock } from "bun:test";
import { sql } from "drizzle-orm";
import { pruneStateTransitions } from "./retention-job";

// Which rows survive is proven against real Postgres in
// `run-history.it.test.ts`; this pins that the sweep is a single delete.
describe("pruneStateTransitions", () => {
  it("prunes with one delete statement", async () => {
    const where = mock(() => Promise.resolve());
    const db = {
      selectDistinctOn: mock(() => ({
        from: () => ({ where: () => ({ orderBy: () => sql`select 1` }) }),
      })),
      delete: mock(() => ({ where })),
    };
    await pruneStateTransitions({
      db: db as never,
      systemId: "system-1",
      rawRetentionDays: 7,
    });
    expect(where).toHaveBeenCalledTimes(1);
  });
});
