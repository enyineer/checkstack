import { describe, expect, it, mock } from "bun:test";
import type { EmitHookFn, SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { coreHooks } from "@checkstack/backend-api";
import {
  DEFAULT_METRIC_STREAM_CONFIG,
  metricstreamContract,
  metricstreamResourceTypes,
} from "@checkstack/metricstream-common";
import { createMetricstreamService } from "./api/service";
import { createSystemLinkOperations } from "./api/system-links";
import { clearDeletedEnvironment } from "./environment-cleanup";
import type { Storage } from "./storage";
import type * as schema from "./schema";

/**
 * Every outbox lifecycle emission of this package is recorded THROUGH the
 * transaction doing the write, as the LAST step of that transaction. These tests
 * run each write path against a fake database whose `transaction(cb)` hands the
 * callback a recorded `tx`, and assert: (a) the emit receives that SAME `tx`,
 * (b) the emit comes after the write statements, (c) a write that throws emits
 * nothing, (d) the payload.
 */

type Step = "insert" | "update" | "delete" | "select" | "emit";

interface World {
  db: SafeDatabase<typeof schema>;
  tx: object;
  steps: Step[];
  /** What each update wrote, in order. */
  sets: Array<Record<string, unknown>>;
  transactions: number;
  emitHook: EmitHookFn;
  emitted: Array<{ hook: { id: string }; payload: unknown; tx: unknown }>;
}

/**
 * A fake scoped database. Write statements resolve to `rows`; `selectRows` is
 * what a select inside the transaction returns. `failOn` makes the first
 * statement of that kind reject (a failing write).
 */
function createWorld({
  rows = [],
  selectRows = [],
  outerSelectRows = [],
  failOn,
}: {
  rows?: unknown[];
  selectRows?: unknown[];
  /** What a select on the OUTER db (outside any transaction) returns. */
  outerSelectRows?: unknown[];
  failOn?: Step;
} = {}): World {
  const steps: Step[] = [];
  const emitted: World["emitted"] = [];
  const sets: World["sets"] = [];

  function terminal({ step, value }: { step: Step; value: unknown[] }) {
    const run = async (): Promise<unknown[]> => {
      steps.push(step);
      if (failOn === step) throw new Error(`${step} failed`);
      return value;
    };
    // Awaitable, and `.returning()` / `.limit()` resolve to the same rows.
    const chain: Record<string, unknown> = {
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        run().then(resolve, reject),
      returning: () => run(),
      limit: () => run(),
      orderBy: () => chain,
      onConflictDoNothing: () => chain,
    };
    return chain;
  }

  const tx = {
    insert: () => ({ values: () => terminal({ step: "insert", value: rows }) }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        sets.push(values);
        return { where: () => terminal({ step: "update", value: rows }) };
      },
    }),
    delete: () => ({ where: () => terminal({ step: "delete", value: rows }) }),
    select: () => ({
      from: () => ({
        where: () => terminal({ step: "select", value: selectRows }),
      }),
    }),
  };
  const world = {
    steps,
    sets,
    transactions: 0,
    emitted,
    tx,
  } as unknown as World;
  const db = {
    transaction: async (cb: (t: typeof tx) => Promise<unknown>) => {
      world.transactions += 1;
      return cb(tx);
    },
    // Outside a transaction only plain reads are expected.
    select: () => ({
      from: () => ({
        where: () => {
          const rowsOut = outerSelectRows;
          const chain: Record<string, unknown> = {
            then: (resolve: (v: unknown) => unknown) =>
              Promise.resolve(rowsOut).then(resolve),
            limit: async () => rowsOut,
          };
          return chain;
        },
      }),
    }),
  };
  world.db = db as unknown as SafeDatabase<typeof schema>;
  world.emitHook = (async ({
    hook,
    payload,
    tx: emitTx,
  }: {
    hook: { id: string };
    payload: unknown;
    tx?: unknown;
  }) => {
    steps.push("emit");
    emitted.push({ hook, payload, tx: emitTx });
  }) as unknown as EmitHookFn;
  return world;
}

const NOW = new Date("2026-01-01T00:00:00Z");
const STREAM_ROW = {
  id: "stream-1",
  name: "Payments",
  description: null,
  environmentId: null,
  config: DEFAULT_METRIC_STREAM_CONFIG,
  createdAt: NOW,
  updatedAt: NOW,
};

const logger = {
  info: mock(),
  error: mock(),
  warn: mock(),
  debug: mock(),
  child: () => logger,
} as unknown as Logger;
const noopStorage = {} as unknown as Storage;

function service(world: World) {
  return createMetricstreamService({
    db: world.db,
    storage: noopStorage,
    logger,
    now: () => NOW,
  });
}

describe("stream writes record the lifecycle event through their own transaction", () => {
  it("createStream emits core.resource.created through the insert's tx, last", async () => {
    const world = createWorld({ rows: [STREAM_ROW] });

    await service(world).createStream(
      { name: "Payments" },
      { emitHook: world.emitHook },
    );

    expect(world.transactions).toBe(1);
    expect(world.steps).toEqual(["insert", "emit"]);
    expect(world.emitted).toEqual([
      {
        hook: coreHooks.resourceCreated,
        payload: { resourceType: metricstreamResourceTypes.stream, ids: ["stream-1"] },
        tx: world.tx,
      },
    ]);
  });

  it("createStream emits nothing when the insert fails", async () => {
    const world = createWorld({ rows: [STREAM_ROW], failOn: "insert" });

    await expect(
      service(world).createStream({ name: "Payments" }, { emitHook: world.emitHook }),
    ).rejects.toThrow("insert failed");

    expect(world.emitted).toEqual([]);
  });

  it("updateStream emits core.resource.updated with the changed fields through the update's tx", async () => {
    const world = createWorld({ rows: [STREAM_ROW], outerSelectRows: [STREAM_ROW] });

    await service(world).updateStream(
      { id: "stream-1", body: { name: "Renamed" } },
      { emitHook: world.emitHook },
    );

    expect(world.steps).toEqual(["update", "emit"]);
    expect(world.emitted).toEqual([
      {
        hook: coreHooks.resourceUpdated,
        payload: {
          resourceType: metricstreamResourceTypes.stream,
          ids: ["stream-1"],
          changedFields: ["name"],
        },
        tx: world.tx,
      },
    ]);
  });

  it("updateStream with one setting keeps every setting the caller left out", async () => {
    const stored = { ...DEFAULT_METRIC_STREAM_CONFIG, seriesCap: 123, minuteRetentionHours: 5 };
    const world = createWorld({
      rows: [{ ...STREAM_ROW, config: stored }],
      outerSelectRows: [{ ...STREAM_ROW, config: stored }],
    });
    // The request goes through the contract's own input, as on the wire.
    const input = metricstreamContract.updateStream["~orpc"].inputSchema!.parse({
      id: "stream-1",
      body: { config: { hourlyRetentionDays: 30 } },
    }) as Parameters<ReturnType<typeof service>["updateStream"]>[0];

    await service(world).updateStream(input, { emitHook: world.emitHook });

    expect(world.sets[0]!.config).toEqual({ ...stored, hourlyRetentionDays: 30 });
  });

  it("updateStream emits nothing when the update fails or matches no row", async () => {
    const failing = createWorld({ rows: [STREAM_ROW], outerSelectRows: [STREAM_ROW], failOn: "update" });
    await expect(
      service(failing).updateStream(
        { id: "stream-1", body: { name: "X" } },
        { emitHook: failing.emitHook },
      ),
    ).rejects.toThrow("update failed");
    expect(failing.emitted).toEqual([]);

    const missing = createWorld({ rows: [], outerSelectRows: [STREAM_ROW] });
    await expect(
      service(missing).updateStream(
        { id: "stream-1", body: { name: "X" } },
        { emitHook: missing.emitHook },
      ),
    ).rejects.toThrow();
    expect(missing.emitted).toEqual([]);
  });

  it("deleteStream emits core.resource.deleted through the cascade's tx after the row delete", async () => {
    const world = createWorld({ rows: [{ id: "stream-1" }] });

    const result = await service(world).deleteStream(
      { id: "stream-1" },
      { emitHook: world.emitHook },
    );

    expect(result).toEqual({ deleted: true });
    expect(world.steps.at(-1)).toBe("emit");
    expect(world.steps.filter((step) => step === "emit")).toHaveLength(1);
    expect(world.emitted).toEqual([
      {
        hook: coreHooks.resourceDeleted,
        payload: { resourceType: metricstreamResourceTypes.stream, ids: ["stream-1"] },
        tx: world.tx,
      },
    ]);
  });

  it("deleteStream emits nothing for a missing stream or a failing cascade", async () => {
    const missing = createWorld({ rows: [] });
    expect(
      await service(missing).deleteStream({ id: "nope" }, { emitHook: missing.emitHook }),
    ).toEqual({ deleted: false });
    expect(missing.emitted).toEqual([]);

    const failing = createWorld({ rows: [{ id: "stream-1" }], failOn: "delete" });
    await expect(
      service(failing).deleteStream({ id: "stream-1" }, { emitHook: failing.emitHook }),
    ).rejects.toThrow("delete failed");
    expect(failing.emitted).toEqual([]);
  });
});

describe("system-link writes record the stream's updated event through their own transaction", () => {
  const linksUpdated = (world: World, ids: string[]) => [
    {
      hook: coreHooks.resourceUpdated,
      payload: {
        resourceType: metricstreamResourceTypes.stream,
        ids,
        changedFields: ["systemLinks"],
      },
      tx: world.tx,
    },
  ];
  // The existence + persisted-set reads happen on the outer db (they gate the
  // readability check); the in-transaction re-read drives the change decision.
  const stream = { id: "stream-1" };

  it("setSystemLinks emits through the replacement's tx when the set changed", async () => {
    const world = createWorld({
      outerSelectRows: [{ ...stream, systemId: "sys-old" }],
      selectRows: [{ systemId: "sys-old" }],
    });

    const result = await createSystemLinkOperations({ db: world.db }).setSystemLinks(
      {
        streamId: "stream-1",
        systemIds: ["sys-new"],
        assertAddedReadable: async () => {},
      },
      { emitHook: world.emitHook },
    );

    expect(result).toEqual({ changed: true });
    expect(world.steps).toEqual(["select", "delete", "insert", "emit"]);
    expect(world.emitted).toEqual(linksUpdated(world, ["stream-1"]));
  });

  it("setSystemLinks emits nothing when the set is unchanged or the write fails", async () => {
    const same = createWorld({
      outerSelectRows: [{ ...stream, systemId: "sys-1" }],
      selectRows: [{ systemId: "sys-1" }],
    });
    const result = await createSystemLinkOperations({ db: same.db }).setSystemLinks(
      {
        streamId: "stream-1",
        systemIds: ["sys-1"],
        assertAddedReadable: async () => {},
      },
      { emitHook: same.emitHook },
    );
    expect(result).toEqual({ changed: false });
    expect(same.emitted).toEqual([]);

    const failing = createWorld({
      outerSelectRows: [{ ...stream, systemId: "sys-old" }],
      selectRows: [],
      failOn: "insert",
    });
    await expect(
      createSystemLinkOperations({ db: failing.db }).setSystemLinks(
        {
          streamId: "stream-1",
          systemIds: ["sys-1"],
          assertAddedReadable: async () => {},
        },
        { emitHook: failing.emitHook },
      ),
    ).rejects.toThrow("insert failed");
    expect(failing.emitted).toEqual([]);
  });

  it("setSystemLinks announces the new set first, and writes nothing when that fails", async () => {
    const world = createWorld({ outerSelectRows: [{ ...stream, systemId: "sys-1" }], selectRows: [{ systemId: "sys-1" }] });
    const announced: unknown[] = [];
    await createSystemLinkOperations({
      db: world.db,
      beforeLinksChange: async (edit) => {
        announced.push({ ...edit, steps: [...world.steps] });
      },
    }).setSystemLinks({ streamId: "stream-1", systemIds: [], assertAddedReadable: async () => {} }, { emitHook: world.emitHook });
    expect(announced).toEqual([{ id: "stream-1", parentIds: [], steps: [] }]);

    const refused = createWorld({ outerSelectRows: [{ ...stream, systemId: "sys-1" }], selectRows: [{ systemId: "sys-1" }] });
    await expect(
      createSystemLinkOperations({
        db: refused.db,
        beforeLinksChange: async () => {
          throw new Error("auth is unreachable");
        },
      }).setSystemLinks({ streamId: "stream-1", systemIds: [], assertAddedReadable: async () => {} }, { emitHook: refused.emitHook }),
    ).rejects.toThrow("auth is unreachable");
    expect(refused.steps).toEqual([]);
  });

  it("removeLinksForSystem announces every stream that lost a link, through the delete's tx", async () => {
    const world = createWorld({
      rows: [{ streamId: "s1" }, { streamId: "s2" }, { streamId: "s1" }],
    });

    const ids = await createSystemLinkOperations({ db: world.db }).removeLinksForSystem(
      { systemId: "sys-1" },
      { emitHook: world.emitHook },
    );

    expect(ids).toEqual(["s1", "s2"]);
    expect(world.steps).toEqual(["delete", "emit"]);
    expect(world.emitted).toEqual(linksUpdated(world, ["s1", "s2"]));
  });

  it("removeLinksForSystem emits nothing when no stream was linked or the delete fails", async () => {
    const none = createWorld({ rows: [] });
    expect(
      await createSystemLinkOperations({ db: none.db }).removeLinksForSystem(
        { systemId: "sys-1" },
        { emitHook: none.emitHook },
      ),
    ).toEqual([]);
    expect(none.emitted).toEqual([]);

    const failing = createWorld({ rows: [{ streamId: "s1" }], failOn: "delete" });
    await expect(
      createSystemLinkOperations({ db: failing.db }).removeLinksForSystem(
        { systemId: "sys-1" },
        { emitHook: failing.emitHook },
      ),
    ).rejects.toThrow("delete failed");
    expect(failing.emitted).toEqual([]);
  });
});

describe("clearDeletedEnvironment", () => {
  it("emits one updated event for the cleared streams through the update's tx", async () => {
    const world = createWorld({ rows: [{ id: "a" }, { id: "b" }] });

    const cleared = await clearDeletedEnvironment({
      db: world.db,
      environmentId: "env-1",
      emitHook: world.emitHook,
    });

    expect(cleared).toEqual(["a", "b"]);
    expect(world.steps).toEqual(["update", "emit"]);
    expect(world.emitted).toEqual([
      {
        hook: coreHooks.resourceUpdated,
        payload: {
          resourceType: metricstreamResourceTypes.stream,
          ids: ["a", "b"],
          changedFields: ["environmentId"],
        },
        tx: world.tx,
      },
    ]);
  });

  it("emits nothing when no stream pointed at the environment or the update fails", async () => {
    const none = createWorld({ rows: [] });
    expect(
      await clearDeletedEnvironment({
        db: none.db,
        environmentId: "env-1",
        emitHook: none.emitHook,
      }),
    ).toEqual([]);
    expect(none.emitted).toEqual([]);

    const failing = createWorld({ rows: [{ id: "a" }], failOn: "update" });
    await expect(
      clearDeletedEnvironment({
        db: failing.db,
        environmentId: "env-1",
        emitHook: failing.emitHook,
      }),
    ).rejects.toThrow("update failed");
    expect(failing.emitted).toEqual([]);
  });
});
