import { describe, expect, test } from "bun:test";
import { oncallContract } from "@checkstack/oncall-common";

/**
 * `whoIsOnCallForGroups` resolves each group, so one read is capped at 200
 * ids by the contract (validated before the handler runs). The groups table in
 * the frontend chunks to this size (`group-chunking.test.tsx`).
 */
const inputSchema = (
  oncallContract.whoIsOnCallForGroups as unknown as {
    "~orpc": {
      inputSchema: { safeParse(value: unknown): { success: boolean } };
    };
  }
)["~orpc"].inputSchema;

const ids = (n: number) =>
  Array.from(
    { length: n },
    (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  );

describe("whoIsOnCallForGroups cap", () => {
  test("accepts exactly 200 groups", () => {
    expect(inputSchema.safeParse({ groupIds: ids(200) }).success).toBe(true);
  });
  test("rejects 201 groups instead of answering a partial result", () => {
    expect(inputSchema.safeParse({ groupIds: ids(201) }).success).toBe(false);
  });
});
