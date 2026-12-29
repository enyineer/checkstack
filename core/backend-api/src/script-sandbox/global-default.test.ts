import { describe, expect, it } from "bun:test";
import type { ConfigService } from "../config-service";
import { createSettingsService } from "../settings-service";
import {
  GLOBAL_SANDBOX_DEFAULT_CONFIG_ID,
  readGlobalSandboxDefault,
  writeGlobalSandboxDefault,
} from "./global-default";
import {
  resolveDefaultSandboxProfile,
  SANDBOX_UID_ENV,
} from "./policy";

/**
 * In-memory ConfigService over a SHARED backing store, simulating the durable
 * Postgres `plugin_configs` table. Two instances built over the SAME `store`
 * stand in for two pods reading the one durable row — the scale-correctness
 * guard (`.claude/rules/state-and-scale.md` Q2: same answer on every pod).
 */
function fakeConfigService(store: Map<string, unknown>): ConfigService {
  return {
    async set<T>({ id, data }: { id: string; data: T }): Promise<void> {
      store.set(id, data);
    },
    async get<T>({ id }: { id: string }): Promise<T | undefined> {
      return store.has(id) ? (store.get(id) as T) : undefined;
    },
    async getRedacted<T>(): Promise<Partial<T> | undefined> {
      throw new Error("not used in these tests");
    },
    async getMany({ entries }: { entries: ReadonlyArray<{ id: string }> }) {
      return new Map(
        entries.flatMap(({ id }) => (store.has(id) ? [[id, store.get(id)] as const] : [])),
      ) as never;
    },
    async delete({ id }: { id: string }): Promise<void> {
      store.delete(id);
    },
    async list(): Promise<string[]> {
      return [...store.keys()];
    },
  };
}

/** The settings service over a fake store (what the plugin hands the helpers). */
function fakeSettings(store: Map<string, unknown>) {
  return createSettingsService({ config: fakeConfigService(store) });
}

describe("readGlobalSandboxDefault", () => {
  it("falls back to the shipped safe default when no row exists (on-by-default holds)", async () => {
    delete process.env[SANDBOX_UID_ENV];
    const settings = fakeSettings(new Map());
    const policy = await readGlobalSandboxDefault({ settings });
    expect(policy).toEqual(resolveDefaultSandboxProfile());
    expect(policy.enabled).toBe(true);
    expect(policy.filesystem.mode).toBe("scratch-plus-ro");
  });

  it("returns the stored durable policy when present", async () => {
    const store = new Map<string, unknown>();
    const settings = fakeSettings(store);
    await writeGlobalSandboxDefault({
      settings,
      policy: { enabled: false },
    });
    const policy = await readGlobalSandboxDefault({ settings });
    expect(policy.enabled).toBe(false);
  });
});

describe("global default is shared, not pod-local (scale-correctness)", () => {
  it("a write on one pod is visible identically on another pod", async () => {
    // ONE shared backing store = the durable Postgres row both pods read.
    const store = new Map<string, unknown>();
    const podA = fakeSettings(store);
    const podB = fakeSettings(store);

    // Admin configures the global default via pod A.
    const written = await writeGlobalSandboxDefault({
      settings: podA,
      policy: { network: { mode: "deny" }, resources: { cpuSeconds: 30 } },
    });

    // Pod B reads the SAME value (not a pod-local copy / default).
    const onB = await readGlobalSandboxDefault({ settings: podB });
    expect(onB).toEqual(written);
    expect(onB.network.mode).toBe("deny");
    expect(onB.resources.cpuSeconds).toBe(30);
  });

  it("stores under the well-known, stable config id", async () => {
    const store = new Map<string, unknown>();
    const settings = fakeSettings(store);
    await writeGlobalSandboxDefault({
      settings,
      policy: { enabled: false },
    });
    expect(store.has(GLOBAL_SANDBOX_DEFAULT_CONFIG_ID)).toBe(true);
  });
});

describe("writeGlobalSandboxDefault", () => {
  it("merges a partial input over the safe default before storing", async () => {
    const store = new Map<string, unknown>();
    const settings = fakeSettings(store);
    const resolved = await writeGlobalSandboxDefault({
      settings,
      policy: { network: { mode: "deny" } },
    });
    expect(resolved.enabled).toBe(true);
    // An unspecified onUnavailable inherits the shipped safe default, which is
    // now fail-closed.
    expect(resolved.onUnavailable).toBe("fail");
    expect(resolved.network.mode).toBe("deny");
  });

  it("a PARTIAL global write does NOT reset the unspecified layers (MINOR fix)", async () => {
    const store = new Map<string, unknown>();
    const settings = fakeSettings(store);
    // Admin loosens only memory; everything else must keep the safe default,
    // NOT collapse to the bare zod field defaults (filesystem off, etc.).
    const resolved = await writeGlobalSandboxDefault({
      settings,
      policy: { resources: { memoryBytes: 2 * 1024 * 1024 * 1024 } },
    });
    expect(resolved.resources.memoryBytes).toBe(2 * 1024 * 1024 * 1024);
    // Unspecified layers preserved from the safe default profile:
    expect(resolved.filesystem.mode).toBe("scratch-plus-ro");
    expect(resolved.privilege.mode).toBe("drop-to-uid");
    expect(resolved.network.denyLinkLocalAndMetadata).toBe(true);
    // Other resource caps from the default profile are preserved too.
    expect(resolved.resources.cpuSeconds).toBe(60);
  });

  it("removes a limit set to null, and keeps one that is left out", async () => {
    const store = new Map<string, unknown>();
    const settings = fakeSettings(store);
    await writeGlobalSandboxDefault({
      settings,
      policy: { resources: { cpuSeconds: null, maxProcesses: 10 } },
    });
    const { resources } = await readGlobalSandboxDefault({ settings });
    expect(resources).not.toHaveProperty("cpuSeconds");
    expect(resources.maxProcesses).toBe(10);
    expect(resources.memoryBytes).toBe(resolveDefaultSandboxProfile().resources.memoryBytes);

    // A later change of something else does not bring the limit back.
    await writeGlobalSandboxDefault({
      settings,
      policy: { network: { mode: "deny" }, resources: { memoryBytes: undefined } },
    });
    const later = await readGlobalSandboxDefault({ settings });
    expect(later.resources).toEqual(resources);
    expect(later.network.mode).toBe("deny");
  });

  it("a global { enabled: false } persists as a disable while keeping the rest", async () => {
    const store = new Map<string, unknown>();
    const settings = fakeSettings(store);
    const resolved = await writeGlobalSandboxDefault({
      settings,
      policy: { enabled: false },
    });
    expect(resolved.enabled).toBe(false);
    // The merge keeps the safe default for the (now-inert) layers.
    expect(resolved.filesystem.mode).toBe("scratch-plus-ro");
  });

  it("rejects an invalid policy (bad bounds) instead of persisting garbage", async () => {
    const store = new Map<string, unknown>();
    const settings = fakeSettings(store);
    await expect(
      writeGlobalSandboxDefault({
        settings,
        policy: { resources: { cpuSeconds: -1 } },
      }),
    ).rejects.toThrow();
    expect(store.size).toBe(0);
  });
});
