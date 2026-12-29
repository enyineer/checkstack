import { describe, expect, it, mock } from "bun:test";
import type { EmitHookFn, SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { coreHooks } from "@checkstack/backend-api";
import {
  DEFAULT_TRACE_STREAM_CONFIG,
  tracestreamResourceTypes,
} from "@checkstack/tracestream-common";
import { createTracestreamService } from "./api/service";
import { clearDeletedEnvironment } from "./environment-cleanup";
import { createStorage, type Storage } from "./storage";
import type * as schema from "./schema";

/**
 * Every outbox lifecycle emission of this package is recorded THROUGH the
 * transaction doing the write, as the LAST step of that transaction. The API
 * service reaches the database only through the storage PORTS, so these tests
 * cover both layers:
 *
 * - the service against a fake `Storage` whose `withWriteTransaction` runs the
 *   callback with a recorded `tx` and recording ports, and
 * - the real `createStorage` over a fake scoped database, proving the ports
 *   handed to the callback run on that SAME transaction and the `tx` it exposes
 *   is the one the statements ran on.
 */

type Step =
  | "streams.create"
  | "streams.update"
  | "streams.delete"
  | "links.list"
  | "links.set"
  | "links.remove"
  | "emit";

interface World {
  storage: Storage;
  tx: object;
  steps: Step[];
  transactions: number;
  emitHook: EmitHookFn;
  emitted: Array<{ hook: { id: string }; payload: unknown; tx: unknown }>;
}

const NOW = new Date("2026-01-01T00:00:00Z");
const STREAM = {
  id: "stream-1",
  name: "Payments",
  description: null,
  environmentId: null,
  config: DEFAULT_TRACE_STREAM_CONFIG,
  createdAt: NOW,
  updatedAt: NOW,
};

/**
 * A fake Storage. `failOn` makes the first call of that step reject. A step the
 * transaction does not reach is simply never recorded.
 */
function createWorld({
  updated = STREAM as typeof STREAM | null,
  deleted = true,
  persistedLinks = [] as string[],
  removedLinkStreams = [] as string[],
  failOn,
}: {
  updated?: typeof STREAM | null;
  deleted?: boolean;
  persistedLinks?: string[];
  removedLinkStreams?: string[];
  failOn?: Step;
} = {}): World {
  const steps: Step[] = [];
  const emitted: World["emitted"] = [];
  const tx = {};
  const record = async <T>(step: Step, value: T): Promise<T> => {
    steps.push(step);
    if (failOn === step) throw new Error(`${step} failed`);
    return value;
  };
  const world = { steps, emitted, tx, transactions: 0 } as unknown as World;
  world.storage = {
    deleteStreamData: async () => {},
    withWriteTransaction: async (
      fn: (ports: unknown) => Promise<unknown>,
    ) => {
      world.transactions += 1;
      return fn({
        tx,
        streams: {
          create: () => record("streams.create", STREAM),
          update: () => record("streams.update", updated),
          delete: () => record("streams.delete", deleted),
        },
        systemLinks: {
          listSystemIdsForStream: () => record("links.list", persistedLinks),
          setSystemLinks: () => record("links.set", undefined),
          removeLinksForSystem: () =>
            record("links.remove", removedLinkStreams),
        },
      });
    },
  } as unknown as Storage;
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

const logger = {
  info: mock(),
  error: mock(),
  warn: mock(),
  debug: mock(),
  child: () => logger,
} as unknown as Logger;

function service(
  world: World,
  options: Pick<Parameters<typeof createTracestreamService>[0], "beforeLinksChange"> = {},
) {
  return createTracestreamService({
    storage: world.storage,
    logger,
    now: () => NOW,
    ...options,
  });
}

describe("stream writes record the lifecycle event through their own transaction", () => {
  it("createStream emits core.resource.created through the write transaction's tx, last", async () => {
    const world = createWorld();

    await service(world).createStream(
      { name: "Payments" },
      { emitHook: world.emitHook },
    );

    expect(world.transactions).toBe(1);
    expect(world.steps).toEqual(["streams.create", "emit"]);
    expect(world.emitted).toEqual([
      {
        hook: coreHooks.resourceCreated,
        payload: { resourceType: tracestreamResourceTypes.stream, ids: ["stream-1"] },
        tx: world.tx,
      },
    ]);
  });

  it("createStream emits nothing when the insert fails", async () => {
    const world = createWorld({ failOn: "streams.create" });

    await expect(
      service(world).createStream({ name: "Payments" }, { emitHook: world.emitHook }),
    ).rejects.toThrow("streams.create failed");

    expect(world.emitted).toEqual([]);
  });

  it("updateStream emits core.resource.updated with the changed fields through the tx", async () => {
    const world = createWorld();

    await service(world).updateStream(
      { id: "stream-1", body: { name: "Renamed" } },
      { emitHook: world.emitHook },
    );

    expect(world.steps).toEqual(["streams.update", "emit"]);
    expect(world.emitted).toEqual([
      {
        hook: coreHooks.resourceUpdated,
        payload: {
          resourceType: tracestreamResourceTypes.stream,
          ids: ["stream-1"],
          changedFields: ["name"],
        },
        tx: world.tx,
      },
    ]);
  });

  it("updateStream emits nothing when the update fails or matches no row", async () => {
    const failing = createWorld({ failOn: "streams.update" });
    await expect(
      service(failing).updateStream(
        { id: "stream-1", body: { name: "X" } },
        { emitHook: failing.emitHook },
      ),
    ).rejects.toThrow("streams.update failed");
    expect(failing.emitted).toEqual([]);

    const missing = createWorld({ updated: null });
    await expect(
      service(missing).updateStream(
        { id: "stream-1", body: { name: "X" } },
        { emitHook: missing.emitHook },
      ),
    ).rejects.toThrow();
    expect(missing.emitted).toEqual([]);
  });

  it("deleteStream emits core.resource.deleted through the row delete's tx", async () => {
    const world = createWorld();

    const result = await service(world).deleteStream(
      { id: "stream-1" },
      { emitHook: world.emitHook },
    );

    expect(result).toEqual({ deleted: true });
    expect(world.steps).toEqual(["streams.delete", "emit"]);
    expect(world.emitted).toEqual([
      {
        hook: coreHooks.resourceDeleted,
        payload: { resourceType: tracestreamResourceTypes.stream, ids: ["stream-1"] },
        tx: world.tx,
      },
    ]);
  });

  it("deleteStream emits nothing for a missing stream or a failing delete", async () => {
    const missing = createWorld({ deleted: false });
    expect(
      await service(missing).deleteStream({ id: "nope" }, { emitHook: missing.emitHook }),
    ).toEqual({ deleted: false });
    expect(missing.emitted).toEqual([]);

    const failing = createWorld({ failOn: "streams.delete" });
    await expect(
      service(failing).deleteStream({ id: "stream-1" }, { emitHook: failing.emitHook }),
    ).rejects.toThrow("streams.delete failed");
    expect(failing.emitted).toEqual([]);
  });
});

describe("system-link writes record the stream's updated event through their own transaction", () => {
  const linksUpdated = (world: World, ids: string[]) => [
    {
      hook: coreHooks.resourceUpdated,
      payload: {
        resourceType: tracestreamResourceTypes.stream,
        ids,
        changedFields: ["systemLinks"],
      },
      tx: world.tx,
    },
  ];

  it("setSystemLinks emits through the replacement's tx when the set changed", async () => {
    const world = createWorld({ persistedLinks: ["sys-old"] });

    await service(world).setSystemLinks(
      { streamId: "stream-1", systemIds: ["sys-new"] },
      { emitHook: world.emitHook },
    );

    expect(world.steps).toEqual(["links.list", "links.set", "emit"]);
    expect(world.emitted).toEqual(linksUpdated(world, ["stream-1"]));
  });

  it("setSystemLinks emits nothing when the set is unchanged or the write fails", async () => {
    const same = createWorld({ persistedLinks: ["sys-1"] });
    await service(same).setSystemLinks(
      { streamId: "stream-1", systemIds: ["sys-1"] },
      { emitHook: same.emitHook },
    );
    expect(same.emitted).toEqual([]);

    const failing = createWorld({ failOn: "links.set" });
    await expect(
      service(failing).setSystemLinks(
        { streamId: "stream-1", systemIds: ["sys-1"] },
        { emitHook: failing.emitHook },
      ),
    ).rejects.toThrow("links.set failed");
    expect(failing.emitted).toEqual([]);
  });

  it("setSystemLinks announces the new set first, and writes nothing when that fails", async () => {
    const world = createWorld({ persistedLinks: ["sys-1"] });
    const announced: unknown[] = [];
    await service(world, {
      beforeLinksChange: async (edit) => {
        announced.push({ ...edit, steps: [...world.steps] });
      },
    }).setSystemLinks({ streamId: "stream-1", systemIds: [] }, { emitHook: world.emitHook });
    expect(announced).toEqual([{ id: "stream-1", parentIds: [], steps: [] }]);

    const refused = createWorld({ persistedLinks: ["sys-1"] });
    await expect(
      service(refused, {
        beforeLinksChange: async () => {
          throw new Error("auth is unreachable");
        },
      }).setSystemLinks({ streamId: "stream-1", systemIds: [] }, { emitHook: refused.emitHook }),
    ).rejects.toThrow("auth is unreachable");
    expect(refused.steps).toEqual([]);
  });

  it("removeSystemLinks announces every stream that lost a link, through the delete's tx", async () => {
    const world = createWorld({ removedLinkStreams: ["s1", "s2"] });

    const ids = await service(world).removeSystemLinks(
      { systemId: "sys-1" },
      { emitHook: world.emitHook },
    );

    expect(ids).toEqual(["s1", "s2"]);
    expect(world.steps).toEqual(["links.remove", "emit"]);
    expect(world.emitted).toEqual(linksUpdated(world, ["s1", "s2"]));
  });

  it("removeSystemLinks emits nothing when no stream was linked or the delete fails", async () => {
    const none = createWorld({ removedLinkStreams: [] });
    expect(
      await service(none).removeSystemLinks({ systemId: "sys-1" }, { emitHook: none.emitHook }),
    ).toEqual([]);
    expect(none.emitted).toEqual([]);

    const failing = createWorld({ failOn: "links.remove" });
    await expect(
      service(failing).removeSystemLinks({ systemId: "sys-1" }, { emitHook: failing.emitHook }),
    ).rejects.toThrow("links.remove failed");
    expect(failing.emitted).toEqual([]);
  });
});

describe("createStorage.withWriteTransaction", () => {
  /** A fake scoped db: every statement kind is recorded with the handle it ran on. */
  function fakeScopedDb() {
    const ran: Array<{ kind: string; on: unknown }> = [];
    const chain = (kind: string, on: unknown, value: unknown[]) => {
      const c: Record<string, unknown> = {
        then: (resolve: (v: unknown) => unknown) => {
          ran.push({ kind, on });
          return Promise.resolve(value).then(resolve);
        },
        returning: () => {
          ran.push({ kind, on });
          return Promise.resolve(value);
        },
        onConflictDoNothing: () => c,
        orderBy: () => c,
      };
      return c;
    };
    const tx: Record<string, unknown> = {};
    tx.insert = () => ({ values: () => chain("insert", tx, [{ ...STREAM }]) });
    tx.delete = () => ({ where: () => chain("delete", tx, []) });
    tx.select = () => ({ from: () => ({ where: () => chain("select", tx, []) }) });
    const db = {
      transaction: async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx),
      insert: () => {
        throw new Error("a write ran OUTSIDE the transaction");
      },
      delete: () => {
        throw new Error("a write ran OUTSIDE the transaction");
      },
      select: () => {
        throw new Error("a read ran OUTSIDE the transaction");
      },
    };
    return { db: db as unknown as SafeDatabase<typeof schema>, tx, ran };
  }

  it("runs the stream and link ports on the exposed tx", async () => {
    const { db, tx, ran } = fakeScopedDb();
    const storage = createStorage({ db });

    let seenTx: unknown;
    await storage.withWriteTransaction(async (ports) => {
      seenTx = ports.tx;
      await ports.streams.create({ name: "Payments" });
      await ports.systemLinks.setSystemLinks({
        streamId: "stream-1",
        systemIds: ["sys-1"],
      });
    });

    expect(seenTx).toBe(tx);
    // create's insert, then the link replacement's delete + insert: every
    // statement ran on the transaction handle, none on the outer db.
    expect(ran.map((entry) => entry.kind)).toEqual(["insert", "delete", "insert"]);
    expect(ran.every((entry) => entry.on === tx)).toBe(true);
  });
});

describe("clearDeletedEnvironment", () => {
  function envWorld({
    rows,
    failOn,
  }: {
    rows: Array<{ id: string }>;
    failOn?: "update";
  }) {
    const steps: string[] = [];
    const emitted: World["emitted"] = [];
    const tx = {
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => {
              steps.push("update");
              if (failOn === "update") throw new Error("update failed");
              return rows;
            },
          }),
        }),
      }),
    };
    const db = {
      transaction: async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx),
    } as unknown as SafeDatabase<typeof schema>;
    const emitHook = (async ({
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
    return { db, tx, steps, emitted, emitHook };
  }

  it("emits one updated event for the cleared streams through the update's tx", async () => {
    const world = envWorld({ rows: [{ id: "a" }, { id: "b" }] });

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
          resourceType: tracestreamResourceTypes.stream,
          ids: ["a", "b"],
          changedFields: ["environmentId"],
        },
        tx: world.tx,
      },
    ]);
  });

  it("emits nothing when no stream pointed at the environment or the update fails", async () => {
    const none = envWorld({ rows: [] });
    expect(
      await clearDeletedEnvironment({
        db: none.db,
        environmentId: "env-1",
        emitHook: none.emitHook,
      }),
    ).toEqual([]);
    expect(none.emitted).toEqual([]);

    const failing = envWorld({ rows: [{ id: "a" }], failOn: "update" });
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
