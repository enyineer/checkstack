import { describe, expect, it, mock } from "bun:test";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";
import { consumeOneTimeId } from "./one-time-id-store";

/** Minimal insert-chain mock returning `rows` from `.returning()`. */
function mockDb({ rows }: { rows: Array<{ key: string }> }) {
  const onConflictDoUpdate = mock(() => ({
    returning: mock(() => Promise.resolve(rows)),
  }));
  const values = mock(() => ({ onConflictDoUpdate }));
  const db = { insert: mock(() => ({ values })) };
  return {
    db: db as unknown as SafeDatabase<typeof schema>,
    values,
    onConflictDoUpdate,
  };
}

describe("consumeOneTimeId", () => {
  it("reports first use when the upsert returns a row", async () => {
    const { db, values } = mockDb({ rows: [{ key: "k" }] });
    const expiresAt = new Date("2026-01-01T00:05:00Z");
    const result = await consumeOneTimeId({ db, key: "k", expiresAt });
    expect(result.firstUse).toBe(true);
    expect(values).toHaveBeenCalledWith({ key: "k", expiresAt });
  });

  it("reports a replay when the conflicting row is still live (no row returned)", async () => {
    const { db, onConflictDoUpdate } = mockDb({ rows: [] });
    const result = await consumeOneTimeId({
      db,
      key: "k",
      expiresAt: new Date("2026-01-01T00:05:00Z"),
    });
    expect(result.firstUse).toBe(false);
    // The update is guarded so a live entry is never overwritten.
    const config = (
      onConflictDoUpdate.mock.calls[0] as unknown as [{ setWhere?: unknown }]
    )[0];
    expect(config.setWhere).toBeDefined();
  });
});
