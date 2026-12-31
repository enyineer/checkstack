import { describe, it, expect, mock } from "bun:test";
import type { EmitHookFn } from "@checkstack/backend-api";
import type { Hook } from "@checkstack/common";
import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import { z } from "zod";
import { secret, Versioned } from "@checkstack/common";
import type { InternalSecretsService } from "@checkstack/secrets-backend";
import { internalSecretName } from "@checkstack/secrets-common";
import { backfillConfigSecrets } from "./config-secrets-backfill";
import {
  healthcheckConfigLockKey,
  isHealthcheckSecretMarker,
} from "./config-secrets";

const collectorSchema = z.object({
  url: z.string(),
  password: secret({ id: "password" }).optional(),
});

function fakeInternalSecrets(): InternalSecretsService & {
  store: Map<string, string>;
} {
  const store = new Map<string, string>();
  return {
    store,
    async set({ parts, value }) {
      store.set(internalSecretName(...parts), value);
    },
    async get({ parts }) {
      return store.get(internalSecretName(...parts));
    },
    async delete({ parts }) {
      store.delete(internalSecretName(...parts));
    },
  };
}

const noopLogger = {
  debug: mock(() => {}),
  info: mock(() => {}),
  warn: mock(() => {}),
  error: mock(() => {}),
} as never;

describe("backfillConfigSecrets", () => {
  it("migrates a registered collector's inline secret even under an UNREGISTERED strategy, per config lock", async () => {
    // One legacy row: strategy plugin is gone, but the collector plugin is
    // present and its config carries an inline plaintext secret.
    let row: Record<string, unknown> = {
      id: "cfg-bf",
      strategyId: "gone.strategy",
      config: { url: "https://x", password: "strategy-plain" }, // no schema -> left as-is
      collectors: [
        {
          id: "c1",
          collectorId: "reg.collector",
          config: { url: "https://y", password: "collector-plain" },
        },
      ],
    };
    const updates: Record<string, unknown>[] = [];
    const tx = {
      update: () => ({
        set: (set: Record<string, unknown>) => {
          updates.push(set);
          row = { ...row, ...set };
          return { where: () => Promise.resolve(undefined) };
        },
      }),
    };
    const emitted: Array<{ id: string; payload: unknown; tx: unknown }> = [];
    const emitHook: EmitHookFn = async ({ hook, payload, tx: emitTx }) => {
      emitted.push({ id: (hook as Hook<unknown>).id, payload, tx: emitTx });
    };
    const db = {
      // Initial scan: `db.select().from(table)` awaited directly.
      // Per-row re-read: `db.select().from(table).where(eq(...))`.
      select: () => ({
        from: () =>
          Object.assign(Promise.resolve([row]), {
            where: () => Promise.resolve([row]),
          }),
      }),
      transaction: async <T,>(callback: (t: typeof tx) => Promise<T>) =>
        callback(tx),
    };

    const registry = { getStrategy: mock(() => undefined) };
    const collectorRegistry = {
      getCollector: mock((id: string) =>
        id === "reg.collector"
          ? { collector: { config: new Versioned({ version: 1, schema: collectorSchema }) } }
          : undefined,
      ),
    };

    const lockKeys: string[] = [];
    const advisoryLock = {
      tryAcquire: mock(async () => ({ release: mock(async () => {}) })),
      withXactLock: async ({ key, fn }: { key: string; fn: () => Promise<unknown> }) => {
        lockKeys.push(key);
        return fn();
      },
    };

    const internalSecrets = fakeInternalSecrets();

    const migratedIds = await backfillConfigSecrets({
      db: db as never,
      registry: registry as never,
      collectorRegistry: collectorRegistry as never,
      internalSecrets,
      advisoryLock: advisoryLock as never,
      emitHook,
      logger: noopLogger,
    });

    expect(migratedIds).toEqual(["cfg-bf"]);

    // The row's update event is recorded through the SAME tx the write used.
    expect(emitted).toEqual([
      {
        id: "core.resource.updated",
        payload: {
          resourceType: healthCheckResourceTypes.configuration,
          ids: ["cfg-bf"],
          changedFields: ["config", "collectors"],
        },
        tx,
      },
    ]);

    // Per-config lock was taken for the row.
    expect(lockKeys).toEqual([healthcheckConfigLockKey("cfg-bf")]);

    // The collector's inline secret was migrated to a marker + the store.
    const persistedCollectors = updates.at(-1)?.collectors as Array<{
      config: Record<string, unknown>;
    }>;
    expect(
      isHealthcheckSecretMarker(persistedCollectors[0].config.password as string),
    ).toBe(true);
    expect([...internalSecrets.store.values()]).toContain("collector-plain");

    // The strategy config (no schema to walk) is left untouched - never wiped,
    // and its legacy plaintext is NOT migrated (nothing else we can do).
    const persistedConfig = updates.at(-1)?.config as Record<string, unknown>;
    expect(persistedConfig.password).toBe("strategy-plain");
    expect([...internalSecrets.store.values()]).not.toContain("strategy-plain");
  });

  it("skips the scan entirely when another pod holds the backfill lock", async () => {
    const advisoryLock = {
      tryAcquire: mock(async () => undefined), // lock not acquired
      withXactLock: mock(async () => {
        throw new Error("must not run when the global lock is unavailable");
      }),
    };
    const migratedIds = await backfillConfigSecrets({
      db: {} as never,
      registry: {} as never,
      collectorRegistry: {} as never,
      internalSecrets: fakeInternalSecrets(),
      advisoryLock: advisoryLock as never,
      emitHook: async () => {},
      logger: noopLogger,
    });
    expect(advisoryLock.withXactLock).not.toHaveBeenCalled();
    // Nothing was rewritten, so nothing is announced.
    expect(migratedIds).toEqual([]);
  });

  it("a failing emit rolls the row's rewrite back and asks for another attempt", async () => {
    const row = {
      id: "cfg-rb",
      strategyId: "gone.strategy",
      config: {},
      collectors: [
        { id: "c1", collectorId: "reg.collector", config: { url: "u", password: "plain" } },
      ],
    };
    const committed: unknown[] = [];
    const db = {
      select: () => ({
        from: () =>
          Object.assign(Promise.resolve([row]), {
            where: () => Promise.resolve([row]),
          }),
      }),
      // Writes are only committed when the callback resolves.
      transaction: async <T,>(
        callback: (t: { update: () => unknown }) => Promise<T>,
      ) => {
        const pending: unknown[] = [];
        const result = await callback({
          update: () => ({
            set: (set: unknown) => {
              pending.push(set);
              return { where: () => Promise.resolve(undefined) };
            },
          }),
        });
        committed.push(...pending);
        return result;
      },
    };
    const run = backfillConfigSecrets({
      db: db as never,
      registry: { getStrategy: mock(() => undefined) } as never,
      collectorRegistry: {
        getCollector: mock(() => ({
          collector: { config: new Versioned({ version: 1, schema: collectorSchema }) },
        })),
      } as never,
      internalSecrets: fakeInternalSecrets(),
      advisoryLock: {
        tryAcquire: mock(async () => ({ release: mock(async () => {}) })),
        withXactLock: async ({ fn }: { fn: () => Promise<unknown> }) => fn(),
      } as never,
      emitHook: async () => {
        throw new Error("outbox down");
      },
      logger: noopLogger,
    });
    expect(committed).toEqual([]);
    await expect(run).rejects.toThrow("1 configuration(s) are left");
  });
});
