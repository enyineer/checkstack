import { describe, expect, it } from "bun:test";
import {
  StorageIntegrityError,
  StorageNotConfiguredError,
  StorageObjectTooLargeError,
  StorageUnknownNamespaceError,
  streamToBytes,
} from "@checkstack/storage-backend-api";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { createHarness, payload } from "./test-support/harness";
import {
  createMemoryAdapter,
  drain,
  memoryAdapterId,
} from "./test-support/memory";

const PG = memoryAdapterId({ id: "postgres" });
const S3 = memoryAdapterId({ id: "s3" });

function setup() {
  const pg = createMemoryAdapter({
    id: "postgres",
    sizeClasses: ["small"],
    maxObjectBytes: 100,
    defaultFor: ["small"],
  });
  const s3 = createMemoryAdapter({ id: "s3" });
  const harness = createHarness({ adapters: [pg.adapter, s3.adapter] });
  harness.service.registerNamespace({
    id: "storage-small", label: "Test title",
    sizeClass: "small",
    description: "small",
  });
  harness.service.registerNamespace({
    id: "storage-large", label: "Test title",
    sizeClass: "large",
    description: "large",
  });
  return { ...harness, pg, s3 };
}

describe("storage service", () => {
  it("round-trips an object on the default small adapter", async () => {
    const { service, pg } = setup();
    const data = payload({ text: "hello" });
    const stored = await service.put({
      namespace: "storage-small",
      sha256: data.sha256,
      size: data.size,
      body: data.stream(),
    });
    expect(stored.adapterId).toBe(PG);
    expect(pg.store.objects.size).toBe(1);
    const read = await service.get({
      namespace: "storage-small",
      sha256: data.sha256,
    });
    expect(
      new TextDecoder().decode(await drain({ stream: read!.stream })),
    ).toBe("hello");
    expect(
      await service.has({ namespace: "storage-small", sha256: data.sha256 }),
    ).toBe(true);
  });

  it("stores nothing and rejects when the bytes do not match the declared SHA-256", async () => {
    const { service, pg, index } = setup();
    const data = payload({ text: "hello" });
    await expect(
      service.put({
        namespace: "storage-small",
        sha256: "0".repeat(64),
        size: data.size,
        body: data.stream(),
      }),
    ).rejects.toBeInstanceOf(StorageIntegrityError);
    expect(pg.store.objects.size).toBe(0);
    expect(index.rows.size).toBe(0);
  });

  it("rejects an object longer than declared", async () => {
    const { service } = setup();
    const data = payload({ text: "hello world" });
    await expect(
      service.put({
        namespace: "storage-small",
        sha256: data.sha256,
        size: 3,
        body: data.stream(),
      }),
    ).rejects.toBeInstanceOf(StorageIntegrityError);
  });

  it("says large-file storage is not configured until an adapter is chosen", async () => {
    const { service, configs } = setup();
    const data = payload({ text: "model" });
    const state = await service.getNamespaceState({
      namespace: "storage-large",
    });
    expect(state.state).toBe("unconfigured");
    if (state.state === "unconfigured") {
      expect(state.message).toContain("Large files have no place to go");
    }
    await expect(
      service.put({
        namespace: "storage-large",
        sha256: data.sha256,
        size: data.size,
        body: data.stream(),
      }),
    ).rejects.toBeInstanceOf(StorageNotConfiguredError);

    await configs.save({ adapterId: S3, input: {} });
    await configs.select({ sizeClass: "large", adapterId: S3 });
    expect(
      (await service.getNamespaceState({ namespace: "storage-large" })).state,
    ).toBe("ready");
    await service.put({
      namespace: "storage-large",
      sha256: data.sha256,
      size: data.size,
      body: data.stream(),
    });
  });

  it("never lets a large namespace resolve to an adapter that only holds small files", async () => {
    const { service, configs } = setup();
    await configs.select({ sizeClass: "large", adapterId: PG });
    const state = await service.getNamespaceState({
      namespace: "storage-large",
    });
    expect(state.state).toBe("unconfigured");
    const data = payload({ text: "model" });
    await expect(
      service.put({
        namespace: "storage-large",
        sha256: data.sha256,
        size: data.size,
        body: data.stream(),
      }),
    ).rejects.toBeInstanceOf(StorageNotConfiguredError);
  });

  it("enforces the adapter's per-object cap", async () => {
    const { service } = setup();
    const big = payload({ text: "x".repeat(101) });
    await expect(
      service.put({
        namespace: "storage-small",
        sha256: big.sha256,
        size: big.size,
        body: big.stream(),
      }),
    ).rejects.toBeInstanceOf(StorageObjectTooLargeError);
  });

  it("treats a second put of the same object as a no-op", async () => {
    const { service, pg } = setup();
    const data = payload({ text: "same" });
    const args = {
      namespace: "storage-small",
      sha256: data.sha256,
      size: data.size,
    };
    await service.put({ ...args, body: data.stream() });
    await service.put({ ...args, body: data.stream() });
    expect(pg.store.objects.size).toBe(1);
  });

  it("re-stores an object the index lists but the adapter lost", async () => {
    const { service, pg, warnings } = setup();
    const data = payload({ text: "lost" });
    const args = {
      namespace: "storage-small",
      sha256: data.sha256,
      size: data.size,
    };
    await service.put({ ...args, body: data.stream() });
    pg.store.objects.clear();
    await service.put({ ...args, body: data.stream() });
    expect(pg.store.objects.size).toBe(1);
    expect(warnings.some((w) => w.includes("missing there"))).toBe(true);
  });

  it("re-stores an object the adapter holds only in part", async () => {
    const { service, pg, warnings } = setup();
    const data = payload({ text: "whole" });
    const id = { namespace: "storage-small", sha256: data.sha256 };
    await service.put({ ...id, size: data.size, body: data.stream() });
    for (const [key, bytes] of pg.store.objects) {
      pg.store.objects.set(key, bytes.subarray(0, 2));
    }
    expect(await service.has(id)).toBe(false);
    await service.put({ ...id, size: data.size, body: data.stream() });
    expect(await service.has(id)).toBe(true);
    expect(warnings.some((w) => w.includes("incomplete there"))).toBe(true);
  });

  it("rejects an unknown namespace", async () => {
    const { service } = setup();
    await expect(
      service.has({ namespace: "nope", sha256: "0".repeat(64) }),
    ).rejects.toBeInstanceOf(StorageUnknownNamespaceError);
  });

  it("reads a byte range and refuses to buffer an object past maxBytes", async () => {
    const { service, pg } = setup();
    const data = payload({ text: "0123456789" });
    await service.put({
      namespace: "storage-small",
      sha256: data.sha256,
      size: data.size,
      body: data.bytes,
    });
    expect(pg.store.objects.size).toBe(1);
    await expect(
      service.getBytes({
        namespace: "storage-small",
        sha256: data.sha256,
        maxBytes: 5,
      }),
    ).rejects.toBeInstanceOf(StorageObjectTooLargeError);
    const whole = await service.getBytes({
      namespace: "storage-small",
      sha256: data.sha256,
      maxBytes: 50,
    });
    expect(whole?.byteLength).toBe(10);
  });

  it("deletes from the adapter and the index", async () => {
    const { service, pg, index } = setup();
    const data = payload({ text: "bye" });
    await service.put({
      namespace: "storage-small",
      sha256: data.sha256,
      size: data.size,
      body: data.stream(),
    });
    await service.delete({ namespace: "storage-small", sha256: data.sha256 });
    expect(pg.store.objects.size).toBe(0);
    expect(index.rows.size).toBe(0);
    await service.delete({ namespace: "storage-small", sha256: data.sha256 });
    void streamToBytes;
  });

  it("connects an adapter once for many operations and again only after its settings change", async () => {
    const calls = { count: 0 };
    const s3 = createMemoryAdapter({ id: "s3", connectCalls: calls });
    const harness = createHarness({ adapters: [s3.adapter] });
    harness.service.registerNamespace({
      id: "storage-large", label: "Test title",
      sizeClass: "large",
      description: "large",
    });
    await harness.configs.save({ adapterId: S3, input: { label: "one" } });
    await harness.configs.select({ sizeClass: "large", adapterId: S3 });
    for (const text of ["a", "b", "c"]) {
      const data = payload({ text });
      await harness.service.put({
        namespace: "storage-large",
        sha256: data.sha256,
        size: data.size,
        body: data.stream(),
      });
    }
    expect(calls.count).toBe(1);
    // A saved settings change (from any pod) is read on the next operation and replaces the connection.
    await harness.configs.save({ adapterId: S3, input: { label: "two" } });
    const data = payload({ text: "d" });
    await harness.service.put({
      namespace: "storage-large",
      sha256: data.sha256,
      size: data.size,
      body: data.stream(),
    });
    expect(calls.count).toBe(2);
  });

  it("drops the pooled connection when the adapter's plugin is uninstalled", async () => {
    const calls = { count: 0 };
    const s3 = createMemoryAdapter({ id: "s3", connectCalls: calls });
    const harness = createHarness({ adapters: [s3.adapter] });
    harness.service.registerNamespace({
      id: "storage-large", label: "Test title",
      sizeClass: "large",
      description: "large",
    });
    await harness.configs.save({ adapterId: S3, input: {} });
    await harness.configs.select({ sizeClass: "large", adapterId: S3 });
    const data = payload({ text: "x" });
    await harness.service.put({
      namespace: "storage-large",
      sha256: data.sha256,
      size: data.size,
      body: data.stream(),
    });
    expect(harness.pool.heldAdapterIds()).toEqual([S3]);
    unregisterAllRegistriesByOwner({ pluginId: "test-adapters" });
    await Promise.resolve();
    expect(harness.pool.heldAdapterIds()).toEqual([]);
  });
});
