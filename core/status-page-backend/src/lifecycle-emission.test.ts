import { describe, test, expect } from "bun:test";
import type {
  EmitHookFn,
  RpcClient,
  SafeDatabase,
} from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { coreHooks } from "@checkstack/backend-api";
import { statusPageResourceTypes } from "@checkstack/status-page-common";
import { StatusPageService } from "./service";
import type { StatusPageRow } from "./schema";
import type * as schema from "./schema";
import type { WidgetTypeRegistry } from "./widget-registry";

const logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as unknown as Logger;

const registry: WidgetTypeRegistry = {
  register: () => {},
  listSubscriptionCategories: () => [],
  get: () => undefined,
  list: () => [],
};

function pageRow(over: Partial<StatusPageRow> = {}): StatusPageRow {
  return {
    id: "p1",
    slug: "acme",
    title: "Acme",
    visibility: "public",
    theme: { mode: "auto" },
    draftLayout: [],
    publishedLayout: null,
    publishedAt: null,
    customDomain: null,
    customDomainToken: null,
    customDomainVerifiedAt: null,
    createdAt: new Date("2026-06-01T00:00:00Z"),
    updatedAt: new Date("2026-06-01T00:00:00Z"),
    ...over,
  } as StatusPageRow;
}

/**
 * A fake db: `select` returns `existing` (the row lookups and the slug check),
 * writes return `written` or reject when `failWrites` is set.
 */
function fakeDb({
  existing,
  written,
  failWrites = false,
  writeRunners = [],
  txs = [],
}: {
  existing: StatusPageRow[];
  written: StatusPageRow[];
  failWrites?: boolean;
  /** Label (`db` or `tx`) of the runner behind every write, in order. */
  writeRunners?: string[];
  /** Every transaction handle `db.transaction` handed out. */
  txs?: unknown[];
}): SafeDatabase<typeof schema> {
  const settle = (rows: StatusPageRow[]) =>
    failWrites ? Promise.reject(new Error("write failed")) : Promise.resolve(rows);
  const selectChain = {
    from: () => selectChain,
    where: () => selectChain,
    limit: () => Promise.resolve(existing),
    // The slug check and `requireRow` await the chain through `.limit(1)`.
    then: (resolve: (rows: StatusPageRow[]) => void) => resolve(existing),
  };
  const runner = (label: string) => {
    const writeChain = {
      values: () => writeChain,
      set: () => writeChain,
      where: () => writeChain,
      returning: () => {
        writeRunners.push(label);
        return settle(written);
      },
    };
    return {
      select: () => selectChain,
      insert: () => writeChain,
      update: () => writeChain,
      delete: () => writeChain,
    };
  };
  return {
    ...runner("db"),
    transaction: (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = runner("tx");
      txs.push(tx);
      return fn(tx);
    },
  } as unknown as SafeDatabase<typeof schema>;
}

function harness({
  existing = [pageRow()],
  written = [pageRow()],
  failWrites = false,
  ...deps
}: {
  existing?: StatusPageRow[];
  written?: StatusPageRow[];
  failWrites?: boolean;
} & Partial<
  Pick<
    ConstructorParameters<typeof StatusPageService>[0],
    "registry" | "beforeLinksChange"
  >
> = {}) {
  const emitted: { id: string; payload: unknown }[] = [];
  const emittedTx: unknown[] = [];
  const writeRunners: string[] = [];
  const txs: unknown[] = [];
  const emitHook = (async ({
    hook,
    payload,
    tx,
  }: {
    hook: { id: string };
    payload: unknown;
    tx?: unknown;
  }) => {
    emitted.push({ id: hook.id, payload });
    emittedTx.push(tx);
  }) as unknown as EmitHookFn;
  const service = new StatusPageService({
    db: fakeDb({ existing, written, failWrites, writeRunners, txs }),
    registry,
    rpcClient: { forPlugin: () => ({}) as never } as RpcClient,
    logger,
    txtResolver: async () => [],
    primaryHost: null,
    getEmitHook: () => emitHook,
    ...deps,
  });
  return { service, emitted, emittedTx, writeRunners, txs };
}

const type = statusPageResourceTypes.page;

/** The write ran on a transaction handle and the event was recorded through it. */
function expectAtomic({
  emittedTx,
  writeRunners,
  txs,
  emits,
}: {
  emittedTx: unknown[];
  writeRunners: string[];
  txs: unknown[];
  emits: number;
}) {
  expect(emittedTx).toHaveLength(emits);
  expect(writeRunners).toHaveLength(emits);
  expect(writeRunners.every((label) => label === "tx")).toBe(true);
  expect(txs).toHaveLength(emits);
  emittedTx.forEach((tx, index) => expect(tx).toBe(txs[index]));
}

describe("the systems a page will show are announced before the write", () => {
  const showing = (...systemIds: string[]) => [
    { id: "b1", type: "test.systems", config: { systemIds } },
  ];
  /** One widget that shows the systems its config names. */
  const systemsRegistry = {
    ...registry,
    get: () => ({
      qualifiedId: "test.systems",
      label: "Systems",
      boundResources: () => [],
      resolveScopedSystems: async ({ config }: { config: { systemIds: string[] } }) =>
        new Set(config.systemIds),
    }),
  } as unknown as WidgetTypeRegistry;
  const world = ({ row, fails = false }: { row: StatusPageRow; fails?: boolean }) => {
    const announced: unknown[] = [];
    const made = harness({
      existing: [row],
      registry: systemsRegistry,
      beforeLinksChange: async (edit) => {
        announced.push(edit);
        expect(made.writeRunners).toEqual([]);
        if (fails) throw new Error("auth is unreachable");
      },
    });
    return { ...made, announced };
  };

  test("for a draft, the systems of the new draft", async () => {
    const page = world({ row: pageRow({ draftLayout: showing("S1") }) });
    await page.service.update({ id: "p1", draftLayout: [] });
    expect(page.announced).toEqual([{ id: "p1", parentIds: [] }]);
  });

  test("a published page keeps its systems until the new draft is published", async () => {
    const row = pageRow({ draftLayout: showing("S1"), publishedLayout: showing("S1") });
    const edited = world({ row });
    await edited.service.update({ id: "p1", draftLayout: [] });
    expect(edited.announced).toEqual([{ id: "p1", parentIds: ["S1"] }]);

    const published = world({ row: { ...row, draftLayout: [] } });
    await published.service.publish({ id: "p1", userClient: {} as RpcClient });
    expect(published.announced).toEqual([{ id: "p1", parentIds: [] }]);

    const unpublished = world({ row: { ...row, draftLayout: [] } });
    await unpublished.service.unpublish("p1");
    expect(unpublished.announced).toEqual([{ id: "p1", parentIds: [] }]);
  });

  test("nothing is written when it fails", async () => {
    const page = world({ row: pageRow({ draftLayout: showing("S1") }), fails: true });
    await expect(page.service.update({ id: "p1", draftLayout: [] })).rejects.toThrow(
      "auth is unreachable",
    );
    expect(page.writeRunners).toEqual([]);
  });
});

describe("status page lifecycle emission", () => {
  test("create emits core.resource.created with the new id", async () => {
    const { service, emitted } = harness({ existing: [] });
    await service.create({ title: "Acme", slug: "acme" });
    expect(emitted).toEqual([
      {
        id: coreHooks.resourceCreated.id,
        payload: { resourceType: type, ids: ["p1"] },
      },
    ]);
  });

  test("update emits core.resource.updated with the changed fields", async () => {
    const { service, emitted } = harness();
    await service.update({ id: "p1", title: "New", theme: { mode: "dark" } });
    expect(emitted).toEqual([
      {
        id: coreHooks.resourceUpdated.id,
        payload: {
          resourceType: type,
          ids: ["p1"],
          changedFields: ["title", "theme"],
        },
      },
    ]);
  });

  test("an update that changes nothing emits nothing", async () => {
    const { service, emitted } = harness();
    await service.update({ id: "p1" });
    expect(emitted).toEqual([]);
  });

  test("publish and unpublish emit an update of the published snapshot", async () => {
    const { service, emitted } = harness();
    await service.publish({ id: "p1", userClient: {} as RpcClient });
    await service.unpublish("p1");
    expect(emitted.map((e) => e.payload)).toEqual([
      {
        resourceType: type,
        ids: ["p1"],
        changedFields: ["publishedLayout", "publishedAt"],
      },
      {
        resourceType: type,
        ids: ["p1"],
        changedFields: ["publishedLayout", "publishedAt"],
      },
    ]);
  });

  test("custom-domain changes emit an update of customDomain", async () => {
    const { service, emitted } = harness({
      existing: [
        pageRow({ customDomain: "status.acme.test", customDomainToken: "t" }),
      ],
    });
    await service.setCustomDomain({ id: "p1", domain: "status.acme.test" });
    await service.removeCustomDomain({ id: "p1" });
    expect(emitted).toHaveLength(2);
    for (const event of emitted) {
      expect(event.id).toBe(coreHooks.resourceUpdated.id);
      expect(event.payload).toEqual({
        resourceType: type,
        ids: ["p1"],
        changedFields: ["customDomain"],
      });
    }
  });

  test("delete emits core.resource.deleted only when a row was deleted", async () => {
    const hit = harness({ written: [pageRow()] });
    expect(await hit.service.remove("p1")).toBe(true);
    expect(hit.emitted).toEqual([
      {
        id: coreHooks.resourceDeleted.id,
        payload: { resourceType: type, ids: ["p1"] },
      },
    ]);

    const miss = harness({ written: [] });
    expect(await miss.service.remove("gone")).toBe(false);
    expect(miss.emitted).toEqual([]);
  });

  test("every write path records its event through the write's own transaction", async () => {
    const create = harness({ existing: [] });
    await create.service.create({ title: "Acme", slug: "acme" });
    expectAtomic({ ...create, emits: 1 });

    const update = harness();
    await update.service.update({ id: "p1", title: "x" });
    expectAtomic({ ...update, emits: 1 });

    const publish = harness();
    await publish.service.publish({ id: "p1", userClient: {} as RpcClient });
    await publish.service.unpublish("p1");
    expectAtomic({ ...publish, emits: 2 });

    const domain = harness({
      existing: [pageRow({ customDomain: "status.acme.test", customDomainToken: "t" })],
    });
    await domain.service.setCustomDomain({ id: "p1", domain: "status.acme.test" });
    await domain.service.removeCustomDomain({ id: "p1" });
    expectAtomic({ ...domain, emits: 2 });

    const remove = harness({ written: [pageRow()] });
    await remove.service.remove("p1");
    expectAtomic({ ...remove, emits: 1 });
  });

  test("a failing write emits nothing", async () => {
    const { service, emitted } = harness({ existing: [], failWrites: true });
    await expect(
      service.create({ title: "Acme", slug: "acme" }),
    ).rejects.toThrow("write failed");
    expect(emitted).toEqual([]);

    const failing = harness({ failWrites: true });
    await expect(failing.service.update({ id: "p1", title: "x" })).rejects.toThrow();
    await expect(failing.service.unpublish("p1")).rejects.toThrow();
    await expect(failing.service.remove("p1")).rejects.toThrow();
    expect(failing.emitted).toEqual([]);
  });

  test("a failing emit is surfaced, not swallowed", async () => {
    const service = new StatusPageService({
      db: fakeDb({ existing: [], written: [pageRow()] }),
      registry,
      rpcClient: { forPlugin: () => ({}) as never } as RpcClient,
      logger,
      txtResolver: async () => [],
      primaryHost: null,
      getEmitHook: () => (async () => {
        throw new Error("bus down");
      }) as unknown as EmitHookFn,
    });
    await expect(service.create({ title: "Acme", slug: "acme" })).rejects.toThrow("bus down");
  });
});
