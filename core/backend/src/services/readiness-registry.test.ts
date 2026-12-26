import { describe, it, expect, beforeEach, mock, afterAll } from "bun:test";
import {
  CoreReadinessRegistry,
  createScopedReadinessRegistry,
  registerPluginReadinessCheck,
} from "./readiness-registry";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { createMockLogger } from "@checkstack/test-utils-backend";
import * as realLogger from "../logger";

// Snapshot the real logger before mocking; restore it in afterAll so the stub
// does not leak into later core/backend suites (mock.module is process-global
// and mock.restore() does not undo it).
const realLoggerModule = { ...realLogger };

const mockLogger = createMockLogger();
mock.module("../logger", () => ({
  rootLogger: mockLogger,
}));

afterAll(() => {
  mock.module("../logger", () => realLoggerModule);
});

describe("CoreReadinessRegistry", () => {
  let registry: CoreReadinessRegistry;

  const add = (
    check: Parameters<CoreReadinessRegistry["register"]>[0]["check"],
  ) => registry.register({ check, owner: { pluginId: "test" } });

  beforeEach(() => {
    registry = new CoreReadinessRegistry();
  });

  it("starts empty", () => {
    expect(registry.isEmpty()).toBe(true);
  });

  it("evaluates to ready=true with no probes", async () => {
    const snapshot = await registry.evaluate();
    expect(snapshot.ready).toBe(true);
    expect(snapshot.checks).toHaveLength(0);
  });

  it("aggregates passing probes", async () => {
    add({
      name: "db", label: "Test probe",
      check: async () => ({ ok: true }),
    });
    add({
      name: "queue", label: "Test probe",
      check: async () => ({ ok: true }),
    });
    const snapshot = await registry.evaluate();
    expect(snapshot.ready).toBe(true);
    expect(snapshot.checks).toHaveLength(2);
    expect(snapshot.checks.every((c) => c.ok)).toBe(true);
  });

  it("ready=false when a critical probe fails", async () => {
    add({
      name: "db", label: "Test probe",
      check: async () => ({ ok: false, message: "down" }),
    });
    const snapshot = await registry.evaluate();
    expect(snapshot.ready).toBe(false);
    expect(snapshot.checks[0].message).toBe("down");
  });

  it("ready=true when only a non-critical probe fails", async () => {
    add({
      name: "warmup", label: "Test probe",
      critical: false,
      check: async () => ({ ok: false }),
    });
    add({
      name: "db", label: "Test probe",
      check: async () => ({ ok: true }),
    });
    const snapshot = await registry.evaluate();
    expect(snapshot.ready).toBe(true);
  });

  it("treats thrown probes as failed and surfaces the error", async () => {
    add({
      name: "boom", label: "Test probe",
      check: async () => {
        throw new Error("kaboom");
      },
    });
    const snapshot = await registry.evaluate();
    expect(snapshot.ready).toBe(false);
    expect(snapshot.checks[0].ok).toBe(false);
    expect(snapshot.checks[0].error).toBe("kaboom");
  });

  it("throws on a duplicate name, naming both plugins, and keeps the first probe", async () => {
    registry.register({
      owner: { pluginId: "first-plugin" },
      check: { name: "db", label: "Test probe", check: async () => ({ ok: false }) },
    });
    expect(() =>
      registry.register({
        owner: { pluginId: "second-plugin" },
        check: { name: "db", label: "Test probe", check: async () => ({ ok: true }) },
      }),
    ).toThrow(/first-plugin.*second-plugin|second-plugin.*first-plugin/);
    const snapshot = await registry.evaluate();
    expect(snapshot.checks).toHaveLength(1);
    expect(snapshot.checks[0].ok).toBe(false);
  });

  it("removes an uninstalled plugin's probes from /ready", async () => {
    registry.register({
      owner: { pluginId: "gone" },
      check: { name: "gone-probe", label: "Test probe", check: async () => ({ ok: false }) },
    });
    registry.register({
      owner: { pluginId: "kept" },
      check: { name: "kept-probe", label: "Test probe", check: async () => ({ ok: true }) },
    });
    unregisterAllRegistriesByOwner({ pluginId: "gone" });
    const snapshot = await registry.evaluate();
    expect(snapshot.checks.map((c) => c.name)).toEqual(["kept-probe"]);
    expect(snapshot.ready).toBe(true);
  });

  it("runs probes in parallel (both probes in flight at once)", async () => {
    // A wall-clock bound (elapsed < 95ms) flaked under full-suite machine
    // load. Prove parallelism structurally instead: each probe records how
    // many probes were in flight when it started. Sequential evaluation
    // (await one probe, then start the next) can never overlap, so
    // maxInFlight === 2 discriminates parallel from sequential regardless
    // of how slowly the machine schedules timers.
    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let inFlight = 0;
    let maxInFlight = 0;
    const probe = async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await delay(50);
      inFlight--;
      return { ok: true };
    };
    add({ name: "slow-1", label: "Test probe", check: probe });
    add({ name: "slow-2", label: "Test probe", check: probe });
    await registry.evaluate();
    expect(maxInFlight).toBe(2);
  });

  it("scoped registry forwards register() to the global", () => {
    const scoped = createScopedReadinessRegistry({
      global: registry,
      owner: { pluginId: "test" },
    });
    scoped.register({ name: "x", label: "Test probe", check: async () => ({ ok: true }) });
    expect(registry.isEmpty()).toBe(false);
  });
});

describe("registerPluginReadinessCheck", () => {
  it("names the probe after the plugin, owns it, and gives it an abort signal", async () => {
    const registry = new CoreReadinessRegistry();
    let seenSignal: AbortSignal | undefined;
    registerPluginReadinessCheck({
      registry,
      pluginId: "pool",
      check: {
        name: "connected", label: "Test probe",
        critical: true,
        check: async ({ signal }) => {
          seenSignal = signal;
          return { ok: false, message: "down" };
        },
      },
    });
    const snapshot = await registry.evaluate();
    expect(snapshot.checks.map((check) => check.name)).toEqual([
      "pool.connected",
    ]);
    expect(snapshot.ready).toBe(false);
    expect(seenSignal?.aborted).toBe(false);

    // Uninstalling the plugin removes its probe.
    unregisterAllRegistriesByOwner({ pluginId: "pool" });
    expect((await registry.evaluate()).checks).toEqual([]);
  });

  it("reports the probe's label, resolving a Text, next to its stable name", async () => {
    const registry = new CoreReadinessRegistry();
    registerPluginReadinessCheck({
      registry,
      pluginId: "pool",
      check: {
        name: "connected",
        label: "Connection pool is connected",
        check: async () => ({ ok: true }),
      },
    });
    registerPluginReadinessCheck({
      registry,
      pluginId: "pool",
      check: { name: "plain", label: "Test probe", check: async () => ({ ok: true }) },
    });
    const snapshot = await registry.evaluate();
    expect(snapshot.checks.map(({ name, label }) => ({ name, label }))).toEqual(
      [
        { name: "pool.connected", label: "Connection pool is connected" },
        { name: "pool.plain", label: "Test probe" },
      ],
    );
    unregisterAllRegistriesByOwner({ pluginId: "pool" });
  });

  it("a probe that ignores its signal fails instead of hanging the endpoint", async () => {
    const registry = new CoreReadinessRegistry();
    let aborted = false;
    registerPluginReadinessCheck({
      registry,
      pluginId: "pool",
      timeoutMs: 10,
      check: {
        name: "stuck",
        label: "Test probe",
        check: ({ signal }) => {
          signal.addEventListener("abort", () => {
            aborted = true;
          });
          return new Promise(() => {});
        },
      },
    });
    const snapshot = await registry.evaluate();
    expect(snapshot.ready).toBe(false);
    expect(snapshot.checks[0]).toMatchObject({ ok: false, message: "timed out after 0.01 s" });
    expect(aborted).toBe(true);
    unregisterAllRegistriesByOwner({ pluginId: "pool" });
  });

  it("rejects a second probe with the same name from the same plugin", () => {
    const registry = new CoreReadinessRegistry();
    const check = { name: "dup", label: "Test probe", check: async () => ({ ok: true }) };
    registerPluginReadinessCheck({ registry, pluginId: "pool", check });
    expect(() =>
      registerPluginReadinessCheck({ registry, pluginId: "pool", check }),
    ).toThrow(/pool\.dup/);
  });
});
