import { describe, expect, it } from "bun:test";
import { createResourceDeletedListener } from "./resource-deleted-listener";

/**
 * In-memory subscribers with the contract of
 * `SubscriberService.removeSystemReferences` (the real SQL is covered by
 * `subscriber-service.it.test.ts`): a filter that named only the deleted
 * system removes the subscriber, otherwise the id is dropped from the filter,
 * an unfiltered (null) subscriber is untouched.
 */
function createSubscribers(initial: Record<string, string[] | null>) {
  const rows = new Map(Object.entries(initial));
  return {
    rows,
    removeSystemReferences: async ({ systemId }: { systemId: string }) => {
      for (const [id, systems] of [...rows]) {
        if (!systems?.includes(systemId)) continue;
        const rest = systems.filter((s) => s !== systemId);
        if (rest.length === 0) rows.delete(id);
        else rows.set(id, rest);
      }
    },
  };
}

describe("status-page resourceDeleted listener", () => {
  it("removes exactly the deleted ids from filters and keeps unrelated subscribers", async () => {
    const subs = createSubscribers({
      onlyGone: ["gone"],
      mixed: ["gone", "kept"],
      other: ["kept"],
      everything: null,
    });
    const listener = createResourceDeletedListener({
      removeSystemReferences: subs.removeSystemReferences,
    });

    await listener({ resourceType: "catalog.system", ids: ["gone"] });

    expect(Object.fromEntries(subs.rows)).toEqual({
      mixed: ["kept"],
      other: ["kept"],
      everything: null,
    });
  });

  it("handles every id of one delivery", async () => {
    const subs = createSubscribers({ a: ["x"], b: ["y"], c: ["z"] });
    const listener = createResourceDeletedListener({
      removeSystemReferences: subs.removeSystemReferences,
    });

    await listener({ resourceType: "catalog.group", ids: ["x", "y"] });

    expect(Object.fromEntries(subs.rows)).toEqual({ c: ["z"] });
  });

  it("is idempotent: a second identical delivery changes nothing", async () => {
    const subs = createSubscribers({ a: ["gone", "kept"], b: ["gone"] });
    const listener = createResourceDeletedListener({
      removeSystemReferences: subs.removeSystemReferences,
    });
    const payload = { resourceType: "catalog.system", ids: ["gone"] };

    await listener(payload);
    await listener(payload);

    expect(Object.fromEntries(subs.rows)).toEqual({ a: ["kept"] });
  });
});
