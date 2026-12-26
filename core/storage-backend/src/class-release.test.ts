import { describe, expect, it } from "bun:test";
import type { AdvisoryLockService } from "@checkstack/backend-api";
import { storedAfterCleanup } from "./class-release";
import type { GcDeps } from "./gc";
import { createHarness, payload } from "./test-support/harness";
import { createMemoryAdapter } from "./test-support/memory";
import { createMemoryGcState } from "./test-support/memory-stores";

const noopLock = {
  tryAcquire: async () => ({ release: async () => undefined }),
} as unknown as AdvisoryLockService;
const logger = { debug() {}, warn() {}, error() {} };

async function setup({
  referenced,
}: {
  referenced?: () => Promise<string[]>;
}) {
  const store = createMemoryAdapter({ id: "big", defaultFor: ["large"] });
  const h = createHarness({ adapters: [store.adapter] });
  h.service.registerNamespace({
    id: "storage-big", label: "Test title",
    sizeClass: "large",
    description: "big files",
    ...(referenced ? { listReferenced: referenced } : {}),
  });
  const gcDeps: GcDeps = {
    namespaces: h.namespaces,
    index: h.index,
    storage: h.service,
    state: createMemoryGcState(),
    advisoryLock: noopLock,
    logger,
  };
  const put = async ({ text }: { text: string }) => {
    const data = payload({ text });
    await h.service.put({
      namespace: "storage-big",
      sha256: data.sha256,
      size: data.size,
      body: data.stream(),
    });
    return data;
  };
  return { ...h, gcDeps, store, put };
}

describe("storedAfterCleanup (turning a class off)", () => {
  it("removes a FRESH unreferenced object (no grace) so the class can be turned off", async () => {
    const t = await setup({ referenced: async () => [] });
    await t.put({ text: "uploaded, then uninstalled" });
    const left = await storedAfterCleanup({
      namespaces: t.namespaces,
      index: t.index,
      gcDeps: t.gcDeps,
      sizeClass: "large",
    });
    expect(left).toBe(0);
    expect(t.store.store.objects.size).toBe(0);
  });

  it("keeps an object a feature still references, and reports it", async () => {
    const keep = payload({ text: "in use" });
    const t = await setup({ referenced: async () => [keep.sha256] });
    await t.put({ text: "in use" });
    await t.put({ text: "garbage" });
    const left = await storedAfterCleanup({
      namespaces: t.namespaces,
      index: t.index,
      gcDeps: t.gcDeps,
      sizeClass: "large",
    });
    expect(left).toBe(1);
    expect(t.store.store.objects.size).toBe(1);
  });

  it("deletes nothing when the feature cannot say what it references", async () => {
    const t = await setup({
      referenced: async () => {
        throw new Error("database is down");
      },
    });
    await t.put({ text: "x" });
    const left = await storedAfterCleanup({
      namespaces: t.namespaces,
      index: t.index,
      gcDeps: t.gcDeps,
      sizeClass: "large",
    });
    expect(left).toBe(1);
    expect(t.store.store.objects.size).toBe(1);
  });

  it("keeps the objects of a namespace that registered no way to list references", async () => {
    const t = await setup({});
    await t.put({ text: "x" });
    const left = await storedAfterCleanup({
      namespaces: t.namespaces,
      index: t.index,
      gcDeps: t.gcDeps,
      sizeClass: "large",
    });
    expect(left).toBe(1);
  });
});
