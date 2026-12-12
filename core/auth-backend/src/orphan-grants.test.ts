import { describe, expect, it, mock } from "bun:test";
import {
  ORPHAN_GRACE_MS,
  sweepOrphanGrants,
  type ExistenceResolver,
  type OrphanSweepStore,
} from "./orphan-grants";

interface FakeTuple {
  objectType: string;
  objectId: string;
  createdAt: Date;
}

const NOW = new Date("2026-06-01T12:00:00Z");
const OLD = new Date(NOW.getTime() - ORPHAN_GRACE_MS - 60_000);
const YOUNG = new Date(NOW.getTime() - 60_000);

/** In-memory store with the same semantics as the drizzle one. */
function fakeStore(tuples: FakeTuple[]): OrphanSweepStore & {
  tuples: FakeTuple[];
} {
  return {
    tuples,
    listObjectTypes: async () =>
      [...new Set(tuples.filter((t) => t.objectId !== "*").map((t) => t.objectType))].toSorted(),
    listObjectIds: async ({ objectType, afterId, limit, olderThan }) => {
      const newest = new Map<string, Date>();
      for (const t of tuples) {
        if (t.objectType !== objectType || t.objectId === "*") continue;
        const seen = newest.get(t.objectId);
        if (!seen || t.createdAt > seen) newest.set(t.objectId, t.createdAt);
      }
      return [...newest.entries()]
        .filter(([id, at]) => at < olderThan && (afterId === undefined || id > afterId))
        .map(([id]) => id)
        .toSorted()
        .slice(0, limit);
    },
    deleteObjects: async ({ objectType, objectIds }) => {
      const before = tuples.length;
      const keep = tuples.filter(
        (t) => !(t.objectType === objectType && objectIds.includes(t.objectId)),
      );
      tuples.length = 0;
      tuples.push(...keep);
      return before - keep.length;
    },
  };
}

const logger = () => ({
  info: mock(() => {}),
  warn: mock(() => {}),
  debug: mock(() => {}),
});

const resolverOf = (existing: string[]): ExistenceResolver => ({
  resolveNames: async (ids) =>
    new Map(ids.filter((id) => existing.includes(id)).map((id) => [id, `name-${id}`])),
});

const tuple = (objectType: string, objectId: string, createdAt = OLD): FakeTuple => ({
  objectType,
  objectId,
  createdAt,
});

describe("sweepOrphanGrants", () => {
  it("removes grants only for ids the owning plugin no longer knows", async () => {
    const store = fakeStore([
      tuple("incident.incident", "live"),
      tuple("incident.incident", "gone"),
      tuple("incident.incident", "gone"),
    ]);
    const result = await sweepOrphanGrants({
      store,
      resolverFor: () => resolverOf(["live"]),
      logger: logger(),
      now: NOW,
    });
    expect(result.removedObjects).toEqual({ "incident.incident": ["gone"] });
    expect(result.removedTuples).toBe(2);
    expect(store.tuples.map((t) => t.objectId)).toEqual(["live"]);
  });

  it("never deletes for a type without a resolver", async () => {
    const store = fakeStore([tuple("mystery.thing", "x")]);
    const result = await sweepOrphanGrants({
      store,
      resolverFor: () => undefined,
      logger: logger(),
      now: NOW,
    });
    expect(store.tuples).toHaveLength(1);
    expect(result.typesChecked).toBe(0);
    expect(result.typesSkipped).toEqual([
      { objectType: "mystery.thing", reason: "no-resolver" },
    ]);
  });

  it("never deletes when the resolver throws, and still sweeps the other types", async () => {
    const store = fakeStore([
      tuple("a.broken", "x"),
      tuple("b.fine", "gone"),
    ]);
    const log = logger();
    const result = await sweepOrphanGrants({
      store,
      resolverFor: (type) =>
        type === "a.broken"
          ? {
              resolveNames: async () => {
                throw new Error("plugin down");
              },
            }
          : resolverOf([]),
      logger: log,
      now: NOW,
    });
    expect(store.tuples.map((t) => t.objectType)).toEqual(["a.broken"]);
    expect(result.typesSkipped).toEqual([
      { objectType: "a.broken", reason: "resolver-failed" },
    ]);
    expect(result.removedObjects).toEqual({ "b.fine": ["gone"] });
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it("never touches type-level (*) tuples", async () => {
    const store = fakeStore([
      tuple("incident.incident", "*"),
      tuple("incident.incident", "gone"),
    ]);
    await sweepOrphanGrants({
      store,
      resolverFor: () => resolverOf([]),
      logger: logger(),
      now: NOW,
    });
    expect(store.tuples.map((t) => t.objectId)).toEqual(["*"]);
  });

  it("keeps tuples younger than the grace period (an in-flight create)", async () => {
    const store = fakeStore([
      tuple("incident.incident", "fresh", YOUNG),
      tuple("incident.incident", "stale"),
    ]);
    await sweepOrphanGrants({
      store,
      resolverFor: () => resolverOf([]),
      logger: logger(),
      now: NOW,
    });
    expect(store.tuples.map((t) => t.objectId)).toEqual(["fresh"]);
  });

  it("is idempotent: a second run finds nothing", async () => {
    const store = fakeStore([tuple("incident.incident", "gone")]);
    const args = {
      store,
      resolverFor: () => resolverOf([]),
      logger: logger(),
      now: NOW,
    };
    expect((await sweepOrphanGrants(args)).removedTuples).toBe(1);
    const second = await sweepOrphanGrants(args);
    expect(second.removedTuples).toBe(0);
    expect(second.removedObjects).toEqual({});
  });

  it("pages through many objects and resolves each page in one set-based call", async () => {
    const ids = Array.from({ length: 25 }, (_, i) => `id-${String(i).padStart(2, "0")}`);
    const store = fakeStore(ids.map((id) => tuple("incident.incident", id)));
    const resolveNames = mock(async (batch: string[]) =>
      new Map(batch.filter((id) => id.endsWith("0")).map((id) => [id, id])),
    );
    const result = await sweepOrphanGrants({
      store,
      resolverFor: () => ({ resolveNames }),
      logger: logger(),
      now: NOW,
      pageSize: 10,
    });
    // 25 ids in pages of 10, 10, 5: three set-based calls, never one per id.
    expect(resolveNames).toHaveBeenCalledTimes(3);
    expect(result.removedObjects["incident.incident"]).toHaveLength(22);
    expect(store.tuples.map((t) => t.objectId)).toEqual(["id-00", "id-10", "id-20"]);
  });

  it("reports each changed type so the caller can bust caches", async () => {
    const store = fakeStore([
      tuple("a.one", "gone"),
      tuple("b.two", "live"),
    ]);
    const onTypeChanged = mock(async (_objectType: string) => {});
    await sweepOrphanGrants({
      store,
      resolverFor: (type) => resolverOf(type === "b.two" ? ["live"] : []),
      logger: logger(),
      now: NOW,
      onTypeChanged,
    });
    expect(onTypeChanged.mock.calls).toEqual([["a.one"]]);
  });
});
