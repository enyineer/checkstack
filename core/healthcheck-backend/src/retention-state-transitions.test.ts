import { describe, it, expect, mock } from "bun:test";
import { pruneStateTransitions } from "./retention-job";

// Which rows survive is proven against real Postgres in
// `run-history.it.test.ts`; this pins that the sweep is a single delete.
describe("pruneStateTransitions", () => {
  it("prunes with one delete statement", async () => {
    const where = mock(() => Promise.resolve());
    const newest = {
      id: "t-newest",
      environment_id: null,
      to_status: "healthy",
      transitioned_at: "2026-01-01 00:00:00",
    };
    const db = {
      execute: mock(async () => ({ rows: [newest] })),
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
