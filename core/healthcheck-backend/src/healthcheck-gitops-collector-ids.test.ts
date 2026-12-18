import { describe, it, expect } from "bun:test";
import { z } from "zod";
import { secret, Versioned } from "@checkstack/backend-api";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";
import { type ReconcileContext } from "@checkstack/gitops-backend-api";
import type { InternalSecretsService } from "@checkstack/secrets-backend";
import { internalSecretName } from "@checkstack/secrets-common";
import type { CollectorConfigEntry } from "@checkstack/healthcheck-common";
import { HealthCheckService } from "./service";
import {
  assignGitOpsCollectorEntryIds,
  buildHealthcheckKind,
} from "./healthcheck-gitops-kinds";
import { healthcheckSecretMarker, healthcheckSecretParts } from "./config-secrets";
import { createStubHealthCheckCache } from "./cache-test-stub";
import { healthCheckConfigurations } from "./schema";

/**
 * L9 regression: GitOps-built collector entries used `id: collectorId`, so two
 * collectors of the SAME type in one check shared an entry id - and the
 * internal secrets keyed by that id overwrote each other (the first collector
 * silently ran with the second one's password). Entry ids must be unique,
 * stable across syncs, and a legacy `id === collectorId` entry must keep its
 * secret on upgrade.
 */

const CPU = "collector-test.login";
const CFG = "44444444-4444-4444-8444-444444444444";

describe("assignGitOpsCollectorEntryIds", () => {
  it("gives two collectors of one type distinct, deterministic ids", () => {
    const ids = assignGitOpsCollectorEntryIds({
      collectors: [{ collectorId: CPU }, { collectorId: "other" }, { collectorId: CPU }],
      stored: undefined,
    }).map((entry) => entry.id);
    expect(ids).toEqual([CPU, "other", `${CPU}#2`]);
  });

  it("reuses stored ids by position within the type (UI UUIDs survive)", () => {
    const ids = assignGitOpsCollectorEntryIds({
      collectors: [{ collectorId: CPU }, { collectorId: CPU }],
      stored: [
        { id: "uuid-a", collectorId: CPU },
        { id: "uuid-b", collectorId: CPU },
      ],
    }).map((entry) => entry.id);
    expect(ids).toEqual(["uuid-a", "uuid-b"]);
  });

  it("splits a legacy collision (two stored entries both id === collectorId)", () => {
    const ids = assignGitOpsCollectorEntryIds({
      collectors: [{ collectorId: CPU }, { collectorId: CPU }],
      stored: [
        { id: CPU, collectorId: CPU },
        { id: CPU, collectorId: CPU },
      ],
    }).map((entry) => entry.id);
    expect(ids).toEqual([CPU, `${CPU}#2`]);
  });

  it("never yields a duplicate, even when a derived id is already taken", () => {
    const ids = assignGitOpsCollectorEntryIds({
      collectors: [{ collectorId: CPU }, { collectorId: CPU }, { collectorId: CPU }],
      stored: [
        { id: `${CPU}#2`, collectorId: CPU },
        { id: `${CPU}#2`, collectorId: CPU },
      ],
    }).map((entry) => entry.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids[0]).toBe(`${CPU}#2`);
  });
});

// ─── End to end through the GitOps kind and the real service ──────────────

const collectorSchema = z.object({
  host: z.string(),
  password: secret({ id: "password" }),
});
const strategySchema = z.object({ url: z.string() });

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

const secretKey = (entryId: string, configurationId = CFG) =>
  internalSecretName(
    ...healthcheckSecretParts({
      configurationId,
      scope: { kind: "collector", entryId },
      secretId: "password",
    }),
  );

type Row = Record<string, unknown>;

/** A DB holding ONE configuration row (create, read, update). */
function createRowDb(initial?: Row) {
  let row: Row | undefined = initial;
  const now = new Date("2026-01-01T00:00:00Z");
  const rowsOf = (table: unknown) =>
    table === healthCheckConfigurations && row ? [row] : [];
  const db = {
    current: () => row,
    insert: (table: unknown) => ({
      values: (values: Row) => {
        if (table === healthCheckConfigurations) {
          row = {
            paused: false,
            isTemplate: false,
            assignmentDefaults: null,
            createdAt: now,
            updatedAt: now,
            ...values,
          };
        }
        return Object.assign(Promise.resolve(undefined), {
          returning: async () => (row ? [row] : []),
        });
      },
    }),
    select: () => ({
      from: (table: unknown) => ({
        where: () =>
          Object.assign(Promise.resolve(rowsOf(table)), {
            for: () => Promise.resolve(rowsOf(table)),
          }),
        innerJoin: () => ({ where: async () => [] }),
        groupBy: async () => [],
      }),
    }),
    update: () => ({
      set: (set: Row) => ({
        where: () => ({
          returning: async () => {
            row = { ...row, ...set };
            return [row];
          },
        }),
      }),
    }),
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
  };
  return db;
}

function buildWorld(initial?: Row) {
  const internalSecrets = fakeInternalSecrets();
  const db = createRowDb(initial);
  const strategy = {
    id: "http",
    config: new Versioned({ version: 1, schema: strategySchema }),
  };
  const collector = {
    config: new Versioned({ version: 1, schema: collectorSchema }),
  };
  const registry = {
    getStrategy: () => strategy,
    getStrategiesWithMeta: () => [
      { strategy, qualifiedId: "test.http", ownerPluginId: "test" },
    ],
  };
  const collectorRegistry = {
    getCollector: (id: string) =>
      id === CPU ? { qualifiedId: CPU, collector } : undefined,
    getCollectors: () => [{ qualifiedId: CPU, collector }],
  };
  const service = new HealthCheckService(
    db as never,
    registry as never,
    collectorRegistry as never,
    undefined,
    undefined,
    {
      internalSecrets,
      secretResolver: {
        resolveForRun: async () => ({ env: {}, masking: undefined }),
      } as never,
    },
  );
  const kind = buildHealthcheckKind({
    createService: () => service,
    getHealthCheckRegistry: () => registry as never,
    getCollectorRegistry: () => collectorRegistry as never,
    getQueueManager: () => ({ getQueue: () => ({}) }) as never,
    getDb: () => db as never,
    getCatalogClient: () => ({ resolveSystemEnvironments: async () => [] }) as never,
    getCache: () => createStubHealthCheckCache(),
  });
  return { kind, db, internalSecrets };
}

const context: ReconcileContext = {
  logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
  resolveEntityRef: async () => undefined,
  resolveSecretsBySchema: async <T>(params: { value: T }) => ({
    resolved: params.value,
    warnings: [],
  }),
};

const entity = (passwords: string[]) => ({
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "Healthcheck",
  metadata: { name: "login-check" },
  spec: {
    strategy: "test.http",
    intervalSeconds: 60,
    config: { url: "https://login.example" },
    collectors: passwords.map((password, index) => ({
      collectorId: CPU,
      config: { host: `host-${index}`, password },
    })),
  },
});

function storedEntries(db: ReturnType<typeof createRowDb>): CollectorConfigEntry[] {
  const collectors = db.current()?.collectors;
  return Array.isArray(collectors) ? collectors : [];
}

describe("GitOps collector entry ids (L9)", () => {
  it("two collectors of the same type keep distinct ids and distinct secrets, stable across syncs", async () => {
    const { kind, db, internalSecrets } = buildWorld();
    const { entityId } = await kind.reconcile({
      entity: entity(["pw-a", "pw-b"]),
      context,
    });
    const firstIds = storedEntries(db).map((entry) => entry.id);
    expect(firstIds).toEqual([CPU, `${CPU}#2`]);
    expect(internalSecrets.store.get(secretKey(CPU, entityId))).toBe("pw-a");
    expect(internalSecrets.store.get(secretKey(`${CPU}#2`, entityId))).toBe("pw-b");

    // Second sync of the same YAML: same ids, same secrets.
    await kind.reconcile({
      entity: entity(["pw-a", "pw-b"]),
      existingEntityId: entityId,
      context,
    });
    expect(storedEntries(db).map((entry) => entry.id)).toEqual(firstIds);
    expect(internalSecrets.store.get(secretKey(CPU, entityId))).toBe("pw-a");
    expect(internalSecrets.store.get(secretKey(`${CPU}#2`, entityId))).toBe("pw-b");
    expect(internalSecrets.store.size).toBe(2);
  });

  it("a legacy entry stored with id === collectorId keeps its id and its secret", async () => {
    const legacyRow: Row = {
      id: CFG,
      name: "login-check",
      strategyId: "test.http",
      config: { url: "https://login.example" },
      collectors: [
        {
          id: CPU,
          collectorId: CPU,
          config: { host: "host-0", password: healthcheckSecretMarker("password") },
        },
      ],
      intervalSeconds: 60,
      paused: false,
      isTemplate: false,
      assignmentDefaults: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const { kind, db, internalSecrets } = buildWorld(legacyRow);
    await internalSecrets.set({
      parts: healthcheckSecretParts({
        configurationId: CFG,
        scope: { kind: "collector", entryId: CPU },
        secretId: "password",
      }),
      value: "legacy-pw",
    });

    await kind.reconcile({
      entity: entity(["legacy-pw"]),
      existingEntityId: CFG,
      context,
    });

    const [entry] = storedEntries(db);
    expect(entry?.id).toBe(CPU);
    expect(entry?.config.password).toBe(healthcheckSecretMarker("password"));
    expect(internalSecrets.store.get(secretKey(CPU))).toBe("legacy-pw");
    expect(internalSecrets.store.size).toBe(1);
  });

  it("splits a legacy collision on the next sync so each collector gets its own secret", async () => {
    const marker = healthcheckSecretMarker("password");
    const collidedRow: Row = {
      id: CFG,
      name: "login-check",
      strategyId: "test.http",
      config: { url: "https://login.example" },
      collectors: [
        { id: CPU, collectorId: CPU, config: { host: "host-0", password: marker } },
        { id: CPU, collectorId: CPU, config: { host: "host-1", password: marker } },
      ],
      intervalSeconds: 60,
      paused: false,
      isTemplate: false,
      assignmentDefaults: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const { kind, db, internalSecrets } = buildWorld(collidedRow);

    await kind.reconcile({
      entity: entity(["pw-a", "pw-b"]),
      existingEntityId: CFG,
      context,
    });

    expect(storedEntries(db).map((entry) => entry.id)).toEqual([CPU, `${CPU}#2`]);
    expect(internalSecrets.store.get(secretKey(CPU))).toBe("pw-a");
    expect(internalSecrets.store.get(secretKey(`${CPU}#2`))).toBe("pw-b");
  });
});
