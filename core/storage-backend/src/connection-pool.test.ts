import { describe, expect, it } from "bun:test";
import type { StorageBackend } from "@checkstack/storage-backend-api";
import { createConnectionPool } from "./connection-pool";
import { createMemoryAdapter, createMemoryStore } from "./test-support/memory";

function closingAdapter() {
  const closed: string[] = [];
  const calls = { count: 0 };
  const store = createMemoryStore();
  const backends: StorageBackend[] = [];
  const { adapter } = createMemoryAdapter({
    id: "pooled",
    store,
    connectCalls: calls,
  });
  const connect = adapter.connect.bind(adapter);
  // Every connection is a distinct object that records its own close.
  adapter.connect = async ({ config }) => {
    await connect({ config });
    const backend: StorageBackend = {
      ...store.backend,
      close: () => {
        closed.push(`closed-${backends.indexOf(backend)}`);
      },
    };
    backends.push(backend);
    return backend;
  };
  return { adapter, closed, calls, backends };
}

describe("connection pool", () => {
  it("reuses a connection while the settings are unchanged (key order does not matter)", async () => {
    const { adapter, calls } = closingAdapter();
    const pool = createConnectionPool();
    const a = await pool.acquire({ adapter, config: { label: "x", extra: 1 } });
    const b = await pool.acquire({ adapter, config: { extra: 1, label: "x" } });
    expect(b).toBe(a);
    expect(calls.count).toBe(1);
  });

  it("connects anew and closes the old connection when the settings change", async () => {
    const { adapter, closed, calls } = closingAdapter();
    const pool = createConnectionPool();
    const first = await pool.acquire({ adapter, config: { label: "one" } });
    const second = await pool.acquire({ adapter, config: { label: "two" } });
    expect(second).not.toBe(first);
    expect(calls.count).toBe(2);
    await Promise.resolve();
    expect(closed).toEqual(["closed-0"]);
  });

  it("shares one in-flight connect between concurrent callers", async () => {
    const { adapter, calls } = closingAdapter();
    const pool = createConnectionPool();
    const [a, b] = await Promise.all([
      pool.acquire({ adapter, config: { label: "x" } }),
      pool.acquire({ adapter, config: { label: "x" } }),
    ]);
    expect(a).toBe(b);
    expect(calls.count).toBe(1);
  });

  it("never keeps a failed connection", async () => {
    const { adapter } = closingAdapter();
    let attempts = 0;
    const original = adapter.connect.bind(adapter);
    adapter.connect = async (args) => {
      attempts += 1;
      if (attempts === 1) throw new Error("credentials rejected");
      return original(args);
    };
    const pool = createConnectionPool();
    await expect(
      pool.acquire({ adapter, config: { label: "x" } }),
    ).rejects.toThrow("credentials rejected");
    expect(pool.heldAdapterIds()).toEqual([]);
    await expect(
      pool.acquire({ adapter, config: { label: "x" } }),
    ).resolves.toBeDefined();
  });

  it("release closes and forgets one adapter's connection; closeAll closes the rest", async () => {
    const { adapter, closed } = closingAdapter();
    const pool = createConnectionPool();
    await pool.acquire({ adapter, config: { label: "x" } });
    await pool.release({ adapterId: adapter.id });
    expect(closed).toEqual(["closed-0"]);
    expect(pool.heldAdapterIds()).toEqual([]);
    await pool.acquire({ adapter, config: { label: "x" } });
    await pool.closeAll();
    expect(closed).toEqual(["closed-0", "closed-1"]);
  });

  it("reports a close that throws without failing the caller", async () => {
    const { adapter } = closingAdapter();
    const errors: string[] = [];
    const original = adapter.connect.bind(adapter);
    adapter.connect = async (args) => ({
      ...(await original(args)),
      close: () => {
        throw new Error("socket already gone");
      },
    });
    const pool = createConnectionPool({
      onCloseError: ({ adapterId }) => errors.push(adapterId),
    });
    await pool.acquire({ adapter, config: { label: "x" } });
    await pool.release({ adapterId: adapter.id });
    expect(errors).toEqual([adapter.id]);
  });
});
