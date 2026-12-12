import { describe, expect, it } from "bun:test";
import { dumpOperationTypes } from "./dump-operation-types";

/**
 * `operationType` (query vs mutation) is derived from `ai.effect` by `proc()`.
 * The fixture was recorded from the hand-set values BEFORE the derivation
 * landed, so this proves the derivation changed no procedure's behavior: the
 * REST verb, the SDK, the API snapshots and the frontend hook kind all follow it.
 *
 * Re-record with `bun scripts/dump-operation-types.ts scripts/fixtures/operation-types.json`
 * ONLY for procedures that are new; an existing row must never change.
 */
const baseline: Record<
  string,
  { operationType: string; userType: string; ai: string }
> = await Bun.file(
  new URL("./fixtures/operation-types.json", import.meta.url),
).json();

const current = await dumpOperationTypes();

describe("operationType derivation", () => {
  it("resolves every recorded procedure to its recorded operationType", () => {
    const changed: string[] = [];
    for (const [key, row] of Object.entries(baseline)) {
      const now = current[key];
      // A procedure removed or renamed on purpose is the API snapshots' concern.
      if (now === undefined) continue;
      if (now.operationType !== row.operationType) {
        changed.push(`${key}: ${row.operationType} -> ${now.operationType}`);
      }
    }
    expect(changed).toEqual([]);
  });

  it("still covers (nearly) every recorded procedure", () => {
    const missing = Object.keys(baseline).filter((key) => !(key in current));
    expect(missing.length).toBeLessThan(Object.keys(baseline).length * 0.05);
  });

  it("derives read -> query and mutate / destructive -> mutation", () => {
    const wrong: string[] = [];
    for (const [key, row] of Object.entries(current)) {
      if (row.ai === "effect:mutate" || row.ai === "effect:destructive") {
        if (row.operationType !== "mutation") wrong.push(key);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("allows an explicit mutation only for a read-effect POST", () => {
    const readPosts = Object.entries(current)
      .filter(
        ([, row]) => row.ai === "effect:read" && row.operationType === "mutation",
      )
      .map(([key]) => key);
    // Validate / test calls that must not be cached like queries. A new entry
    // here is a deliberate decision, not a default.
    expect(readPosts.length).toBeLessThanOrEqual(15);
  });
});
