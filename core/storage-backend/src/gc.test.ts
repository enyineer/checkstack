import { describe, expect, it } from "bun:test";
import type { AdvisoryLockService } from "@checkstack/backend-api";
import { runGc, runNamespaceGc, type GcDeps } from "./gc";
import { createHarness, payload } from "./test-support/harness";
import { createMemoryAdapter } from "./test-support/memory";
import { createMemoryGcState } from "./test-support/memory-stores";

const noopLock = {
  tryAcquire: async () => ({ release: async () => undefined }),
} as unknown as AdvisoryLockService;

const logger = { debug() {}, warn() {}, error() {} };

async function setup({ referenced }: { referenced?: () => Promise<string[]> }) {
  const pg = createMemoryAdapter({ id: "postgres", defaultFor: ["small"] });
  const h = createHarness({ adapters: [pg.adapter] });
  h.service.registerNamespace({
    id: "storage-things", label: "Test title",
    sizeClass: "small",
    description: "storage-things",
    ...(referenced ? { listReferenced: referenced } : {}),
  });
  const deps: GcDeps = {
    namespaces: h.namespaces,
    index: h.index,
    storage: h.core,
    state: createMemoryGcState(),
    advisoryLock: noopLock,
    now: () => Date.now() + 48 * 60 * 60 * 1000,
    logger,
  };
  return { ...h, pg, deps };
}

async function put({
  service,
  text,
}: {
  service: { put: Function };
  text: string;
}) {
  const data = payload({ text });
  await service.put({
    namespace: "storage-things",
    sha256: data.sha256,
    size: data.size,
    body: data.stream(),
  });
  return data;
}

describe("storage clean-up", () => {
  it("deletes unreferenced objects past the grace period and keeps referenced ones", async () => {
    const keep = payload({ text: "keep" });
    const t = await setup({ referenced: async () => [keep.sha256] });
    await put({ service: t.service, text: "keep" });
    await put({ service: t.service, text: "drop" });
    const result = await runNamespaceGc({
      deps: t.deps,
      namespace: "storage-things",
    });
    expect(result).toMatchObject({
      ran: true,
      candidates: 1,
      deleted: 1,
      keptWithinGrace: 0,
    });
    expect(result.bytesReclaimed).toBe(4);
    expect(t.pg.store.objects.size).toBe(1);
    expect(
      await t.service.has({ namespace: "storage-things", sha256: keep.sha256 }),
    ).toBe(true);
  });

  it("keeps an unreferenced object younger than the grace period", async () => {
    const t = await setup({ referenced: async () => [] });
    await put({ service: t.service, text: "fresh" });
    const result = await runNamespaceGc({
      deps: { ...t.deps, now: () => Date.now() },
      namespace: "storage-things",
    });
    expect(result).toMatchObject({
      candidates: 0,
      deleted: 0,
      keptWithinGrace: 1,
    });
    expect(t.pg.store.objects.size).toBe(1);
  });

  it("deletes nothing when the feature cannot say what it references", async () => {
    const t = await setup({
      referenced: async () => {
        throw new Error("database is down");
      },
    });
    await put({ service: t.service, text: "x" });
    const result = await runNamespaceGc({
      deps: t.deps,
      namespace: "storage-things",
    });
    expect(result.ran).toBe(false);
    expect(result.reason).toContain("nothing was deleted");
    expect(t.pg.store.objects.size).toBe(1);
  });

  it("never cleans a namespace that registered no way to list its references", async () => {
    const t = await setup({});
    await put({ service: t.service, text: "x" });
    const [result] = await runGc({ deps: t.deps });
    expect(result?.ran).toBe(false);
    expect(t.pg.store.objects.size).toBe(1);
  });

  it("does not run when another pod holds the namespace lock", async () => {
    const t = await setup({ referenced: async () => [] });
    await put({ service: t.service, text: "x" });
    const result = await runNamespaceGc({
      deps: {
        ...t.deps,
        advisoryLock: {
          tryAcquire: async () => null,
        } as unknown as AdvisoryLockService,
      },
      namespace: "storage-things",
    });
    expect(result.ran).toBe(false);
    expect(t.pg.store.objects.size).toBe(1);
  });
});

describe("storage clean-up and reuse", () => {
  const reuse = {
    "storing the same bytes again": ({
      service,
    }: {
      service: { put: Function };
    }) => put({ service, text: "again" }),
    "asking whether it is stored": ({
      service,
    }: {
      service: { has: Function };
    }) =>
      service.has({
        namespace: "storage-things",
        sha256: payload({ text: "again" }).sha256,
      }),
  };
  for (const [how, use] of Object.entries(reuse)) {
    it(`starts the grace period anew after ${how}`, async () => {
      const t = await setup({ referenced: async () => [] });
      await put({ service: t.service, text: "again" });
      await Bun.sleep(30);
      await use({ service: t.service });
      const result = await runNamespaceGc({
        deps: { ...t.deps, now: () => Date.now() },
        namespace: "storage-things",
        graceMs: 20,
      });
      expect(result).toMatchObject({ deleted: 0, keptWithinGrace: 1 });
      expect(t.pg.store.objects.size).toBe(1);
    });
  }
});
