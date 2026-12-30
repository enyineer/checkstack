import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
} from "bun:test";
import path from "node:path";
import { z } from "zod";
import { eq } from "drizzle-orm";
import {
  withTestDb,
  isIntegrationEnabled,
  createMockLogger,
  createMockSignalService,
  type TestDb, stubRpcClient } from "@checkstack/test-utils-backend";
import {
  SECRET_CLEAR_SENTINEL,
  configString,
  testPluginMetadata,
  Versioned,
  secret,
} from "@checkstack/common";
import { ORPCError } from "@orpc/server";
import type { AuthUser, EventBus, RpcClient } from "@checkstack/backend-api";
import { createSourceTokenKit, RateLimiter } from "@checkstack/ingest-utils";
import { telemetryResourceTypes } from "@checkstack/telemetry-common";
import type { InternalSecretsService } from "@checkstack/secrets-backend";
import * as schema from "./schema";
import { telemetrySources } from "./schema";
import { telemetryHooks, type TelemetryPushTokenInvalidatedPayload } from "@checkstack/telemetry-backend-api";
import {
  createSourceSecretStore,
  isSecretMarkerFor,
  sourceSecretKeyParts,
} from "./secrets";
import { createTelemetryService } from "./service";
import { createTelemetrySecretReferenceContributor } from "./secret-usage-contributor";
import { moveClearSourceSecrets } from "./clear-secret-backfill";
import { createWebhookHandler } from "./webhooks";
import {
  createSatelliteRemovedHandler,
  markSourcesOfMissingSatellites,
  SATELLITE_REMOVED_ERROR,
} from "./satellite/removed";
import { createTelemetrySinkRegistry, createTelemetrySourceRegistry, type RegisteredTelemetrySink } from "./extension-points";
import { defineTelemetrySourceType } from "@checkstack/telemetry-backend-api";

const MIGRATIONS = path.join(import.meta.dir, "..", "drizzle");
const user: AuthUser = { type: "user", id: "u1", accessRules: ["*"] };

function memInternalSecrets(): {
  service: InternalSecretsService;
  store: Map<string, string>;
} {
  const store = new Map<string, string>();
  const key = (parts: string[]) => parts.join(" ");
  return {
    service: {
      set: async ({ parts, value }) => void store.set(key(parts), value),
      get: async ({ parts }) => store.get(key(parts)),
      delete: async ({ parts }) => void store.delete(key(parts)),
    },
    store,
  };
}

const sourceType = defineTelemetrySourceType({
  id: "vendor",
  label: "Vendor",
  description: "",
  signals: ["logs"],
  config: new Versioned({ version: 1, schema: z.object({
    url: configString({ "x-destination": true }).max(500).describe("URL"),
    apiToken: secret().max(500).optional().describe("Token"),
  }) }),
  pull: { defaultIntervalSeconds: 60, minIntervalSeconds: 30, execute: async () => {} },
  webhook: { handle: async () => new Response(null) },
});

/** A webhook type with its own `verify` (stores the raw secret). */
const verifiedWebhookType = defineTelemetrySourceType({
  id: "verifiedhook",
  label: "Verified hook",
  description: "",
  signals: ["logs"],
  config: new Versioned({ version: 1, schema: z.object({}) }),
  webhook: {
    handle: async () => new Response(null, { status: 202 }),
    verify: async ({ request, secret }) => request.headers.get("x-key") === secret,
  },
});

/** Derives metrics from a log stream. */
const deriveType = defineTelemetrySourceType({
  id: "derive",
  label: "Derive",
  description: "",
  signals: ["metrics"],
  config: new Versioned({ version: 1, schema: z.object({
    inputStreamId: z.string().max(100).describe("Input"),
  }) }),
  derive: {
    fromSignal: "logs",
    getInputStreamId: (config) => config.inputStreamId,
    process: async () => {},
  },
});

/** A pull that never ends, whatever it is told. */
const stalledType = defineTelemetrySourceType({
  id: "stalled",
  label: "Stalled",
  description: "",
  signals: ["logs"],
  config: new Versioned({ version: 1, schema: z.object({}) }),
  pull: {
    defaultIntervalSeconds: 60,
    minIntervalSeconds: 30,
    execute: () => new Promise(() => {}),
  },
});

/** Captures the config a pull dry-run executes with (for runConfigTest tests). */
let capturedTestConfig: unknown;
const capturingSourceType = defineTelemetrySourceType({
  id: "capture",
  label: "Capture",
  description: "",
  signals: ["logs"],
  config: new Versioned({ version: 1, schema: z.object({
    url: configString({ "x-destination": true }).max(500).describe("URL"),
    apiToken: secret().max(500).optional().describe("Token"),
  }) }),
  pull: {
    defaultIntervalSeconds: 60,
    minIntervalSeconds: 30,
    execute: async ({ config }) => {
      capturedTestConfig = config;
    },
  },
});

/** A webhook type that verifies vendor HMAC signatures (stores the raw secret). */
const signedWebhookType = defineTelemetrySourceType({
  id: "signedhook",
  label: "Signed hook",
  description: "",
  signals: ["logs"],
  config: new Versioned({ version: 1, schema: z.object({}) }),
  webhook: {
    handle: async () => new Response(null),
    signature: {
      algorithm: "hmac-sha256",
      header: "x-hub-signature-256",
      encoding: "hex",
      prefix: "sha256=",
      basestring: "body",
    },
  },
});

/** The reserved internal-secret store key for a source's raw webhook secret. */
function webhookSecretKey(sourceId: string): string {
  return sourceSecretKeyParts({ sourceId, field: "__webhookSecret" }).join(" ");
}

/** A push type, for token minting / rotation / enable-flip invalidation. */
const pushSourceType = defineTelemetrySourceType({
  id: "otlp",
  label: "OTLP",
  description: "",
  signals: ["logs"],
  config: new Versioned({ version: 1, schema: z.object({}) }),
  push: {
    tokenPrefix: "ckpush_",
    endpoints: [{ kind: "otlp", path: "/api/x/v1/logs", label: "OTLP logs" }],
  },
});

/** A multi-signal push type, for the stream-deletion cascade (keeps a binding). */
const pushMultiType = defineTelemetrySourceType({
  id: "otlp-multi",
  label: "OTLP multi",
  description: "",
  signals: ["logs", "metrics"],
  config: new Versioned({ version: 1, schema: z.object({}) }),
  push: {
    tokenPrefix: "ckpush_",
    endpoints: [{ kind: "otlp", path: "/api/x/v1/all", label: "OTLP" }],
  },
});

/**
 * Called from inside the bus's `emit` of a `core.resource.*` event with the `tx`
 * the service passed (undefined when the service passed none). It runs while the
 * service's write transaction is still open, so it can observe what is visible
 * to OTHER connections at that moment, or throw to fail the transaction.
 */
type LifecycleProbe = (args: {
  hookId: string;
  payload: unknown;
  tx: unknown;
}) => Promise<void>;

/**
 * Fake event bus capturing ONLY push-token invalidation emissions (identified by
 * hook identity), so tests can assert reason + order. Other hooks are ignored.
 */
function capturingBus(
  onLifecycle?: LifecycleProbe,
): {
  bus: EventBus;
  pushEmissions: TelemetryPushTokenInvalidatedPayload[];
  lifecycle: Array<{ hookId: string; payload: unknown }>;
} {
  const pushEmissions: TelemetryPushTokenInvalidatedPayload[] = [];
  const lifecycle: Array<{ hookId: string; payload: unknown }> = [];
  const bus = {
    emit: async ({
      hook,
      payload,
      tx,
    }: {
      hook: { id: string };
      payload: unknown;
      tx?: unknown;
    }) => {
      if (hook === telemetryHooks.pushTokenInvalidated) {
        pushEmissions.push(payload as TelemetryPushTokenInvalidatedPayload);
      }
      if (hook.id.startsWith("core.resource.")) {
        lifecycle.push({ hookId: hook.id, payload });
        await onLifecycle?.({ hookId: hook.id, payload, tx });
      }
    },
    emitLocal: async () => {},
    subscribe: async () => async () => {},
  } as unknown as EventBus;
  return { bus, pushEmissions, lifecycle };
}

/** A satellite-capable pull type, for the binding + notify paths. */
const satelliteSourceType = defineTelemetrySourceType({
  id: "edge",
  label: "Edge",
  description: "",
  signals: ["logs"],
  config: new Versioned({ version: 1, schema: z.object({ url: z.string().max(500).describe("URL") }) }),
  pull: { defaultIntervalSeconds: 60, minIntervalSeconds: 30, execute: async () => {} },
  supportsSatellite: true,
});

function sinkRegistry(manageable?: readonly string[]) {
  const registry = createTelemetrySinkRegistry();
  const logsSink: RegisteredTelemetrySink = {
    signal: "logs",
    ownerPluginId: "logstream",
    streamResourceType: "logstream.stream",
    assertBindable: async ({ streamId }) => {
      if (manageable && !manageable.includes(streamId)) throw new ORPCError("FORBIDDEN");
    },
    describeStream: async () => null,
    write: async () => ({ accepted: 0, rejected: 0 }),
  };
  const metricsSink: RegisteredTelemetrySink = {
    signal: "metrics",
    ownerPluginId: "metricstream",
    streamResourceType: "metricstream.stream",
    assertBindable: async () => {},
    describeStream: async () => null,
    write: async () => ({ accepted: 0, rejected: 0 }),
  };
  registry.register(logsSink, testPluginMetadata({ pluginId: "logstream" }));
  registry.register(metricsSink, testPluginMetadata({ pluginId: "metricstream" }));
  return registry;
}

function build(
  db: TestDb<typeof schema>["db"],
  opts: {
    bindable?: (satelliteId: string) => Promise<void>;
    onLifecycle?: LifecycleProbe;
    /** The log streams the caller may manage. Absent = all. */
    manageableLogStreams?: readonly string[];
  } = {},
) {
  const { service: internalSecrets, store } = memInternalSecrets();
  const sourceRegistry = createTelemetrySourceRegistry();
  sourceRegistry.register(sourceType, testPluginMetadata({ pluginId: "p" }));
  sourceRegistry.register(capturingSourceType, testPluginMetadata({ pluginId: "p" }));
  sourceRegistry.register(satelliteSourceType, testPluginMetadata({ pluginId: "p" }));
  sourceRegistry.register(signedWebhookType, testPluginMetadata({ pluginId: "p" }));
  sourceRegistry.register(pushSourceType, testPluginMetadata({ pluginId: "p" }));
  sourceRegistry.register(pushMultiType, testPluginMetadata({ pluginId: "p" }));
  sourceRegistry.register(verifiedWebhookType, testPluginMetadata({ pluginId: "p" }));
  sourceRegistry.register(deriveType, testPluginMetadata({ pluginId: "p" }));
  sourceRegistry.register(stalledType, testPluginMetadata({ pluginId: "p" }));
  const bindableCalls: string[] = [];
  const notified: string[] = [];
  const scheduled: string[] = [];
  const unscheduled: string[] = [];
  const deletedGrants: { objectType: string; objectId: string }[] = [];
  const { bus, pushEmissions, lifecycle } = capturingBus(opts.onLifecycle);
  // Structural test fake: RpcClient.forPlugin(AuthApi) yields a client that only
  // records deleteObjectRelations (the sole auth call the service makes).
  const rpcClient = stubRpcClient({
    forPlugin: () => ({
      deleteObjectRelations: async (input: {
        objectType: string;
        objectId: string;
      }) => void deletedGrants.push(input),
    }),
  });
  const service = createTelemetryService({
    db,
    sourceRegistry,
    sinkRegistry: sinkRegistry(opts.manageableLogStreams),
    internalSecretsStore: createSourceSecretStore({ internalSecrets }),
    signalService: createMockSignalService(),
    eventBus: bus,
    rpcClient,
    webhookKit: createSourceTokenKit({ prefix: "ckwh_" }),
    reconcile: {
      scheduleSource: async ({ sourceId }) => void scheduled.push(sourceId),
      unscheduleSource: async ({ sourceId }) => void unscheduled.push(sourceId),
    },
    assertSatelliteBindable: async ({ satelliteId }) => {
      bindableCalls.push(satelliteId);
      await opts.bindable?.(satelliteId);
    },
    satellitePush: {
      notifyConfigChanged: ({ satelliteId }) => notified.push(satelliteId),
    },
    logger: createMockLogger(),
    configTestTimeoutMs: 20,
  });
  return {
    service,
    sourceRegistry,
    internalSecrets,
    secretStore: store,
    bindableCalls,
    notified,
    pushEmissions,
    lifecycle,
    scheduled,
    unscheduled,
    deletedGrants,
  };
}

describe.skipIf(!isIntegrationEnabled())("TelemetryService (integration)", () => {
  let testDb: TestDb<typeof schema>;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await testDb.db.delete(telemetrySources);
  });

  const createInput = {
    sourceTypeId: "p.vendor",
    name: "Prod logs",
    config: { url: "https://vendor", apiToken: "secret-value" },
    bindings: [{ signal: "logs" as const, streamId: "stream-1" }],
    enabled: true,
  };

  it("create stores a marker + plaintext, reads back omitting the secret, mints a webhook", async () => {
    const { service, secretStore } = build(testDb.db);
    const created = await service.createSource({ input: createInput, user });

    expect(created.config).toEqual({ url: "https://vendor" });
    expect(created.storedSecretFields).toEqual(["apiToken"]);
    expect(created.webhook?.secret).toMatch(/^ckwh_/);
    expect([...secretStore.values()]).toContain("secret-value");

    const [row] = await testDb.db
      .select()
      .from(telemetrySources)
      .where(eq(telemetrySources.id, created.id));
    expect(
      isSecretMarkerFor({
        value: row!.config.apiToken,
        sourceId: created.id,
        field: "apiToken",
      }),
    ).toBe(true);
    expect(row!.webhookSecretHash).not.toBeNull();
  });

  it("a refused update changes no stored secret", async () => {
    const { service, secretStore } = build(testDb.db);
    const created = await service.createSource({ input: createInput, user });

    await expect(
      service.updateSource({
        id: created.id,
        // Refused: this source type cannot run on a satellite.
        body: {
          config: { url: "https://vendor", apiToken: "replacement" },
          satelliteId: "sat-1",
        },
        user,
      }),
    ).rejects.toThrow("satellite");

    expect([...secretStore.values()]).toContain("secret-value");
    expect([...secretStore.values()]).not.toContain("replacement");
  });

  it("does NOT store a raw webhook secret for a plain-secret webhook type", async () => {
    const { service, secretStore } = build(testDb.db);
    const created = await service.createSource({ input: createInput, user });
    // p.vendor's webhook seam has no `signature` descriptor -> hash-only storage.
    expect(secretStore.has(webhookSecretKey(created.id))).toBe(false);
  });

  it("stores the raw webhook secret for a signature webhook type, and rotate replaces it", async () => {
    const { service, secretStore } = build(testDb.db);
    const created = await service.createSource({
      input: {
        sourceTypeId: "p.signedhook",
        name: "Signed",
        config: {},
        bindings: [{ signal: "logs" as const, streamId: "stream-1" }],
        enabled: true,
      },
      user,
    });

    // The raw secret is stored encrypted under the reserved key and equals the
    // one-time secret handed to the operator.
    const storedKey = webhookSecretKey(created.id);
    expect(secretStore.get(storedKey)).toBe(created.webhook?.secret);

    // Rotate mints a new secret and OVERWRITES the stored HMAC key, so the old
    // secret can no longer produce a valid signature.
    const rotated = await service.rotateWebhookSecret({ id: created.id });
    expect(rotated.secret).not.toBe(created.webhook?.secret);
    expect(secretStore.get(storedKey)).toBe(rotated.secret);
  });

  it("rotating the webhook secret ends an error that no run caused", async () => {
    const { service } = build(testDb.db);
    const created = await service.createSource({ input: createInput, user });
    await testDb.db
      .update(telemetrySources)
      .set({ lastError: "Deliveries are refused" });

    await service.rotateWebhookSecret({ id: created.id });

    const [row] = await testDb.db.select().from(telemetrySources);
    expect(row!.lastError).toBeNull();
  });

  it("clears the raw webhook secret on delete", async () => {
    const { service, secretStore } = build(testDb.db);
    const created = await service.createSource({
      input: {
        sourceTypeId: "p.signedhook",
        name: "Signed",
        config: {},
        bindings: [{ signal: "logs" as const, streamId: "stream-1" }],
        enabled: true,
      },
      user,
    });
    expect(secretStore.has(webhookSecretKey(created.id))).toBe(true);
    await service.deleteSource({ id: created.id });
    expect(secretStore.has(webhookSecretKey(created.id))).toBe(false);
  });

  // ==========================================================================
  // PUSH mode
  // ==========================================================================

  const pushInput = {
    sourceTypeId: "p.otlp",
    name: "OTLP ingest",
    config: {},
    bindings: [{ signal: "logs" as const, streamId: "stream-1" }],
    enabled: true,
  };

  it("create mints a push token shown once, stores only the hash, emits minted", async () => {
    const { service, pushEmissions } = build(testDb.db);
    const created = await service.createSource({ input: pushInput, user });

    // Token + endpoints returned once.
    expect(created.push?.token).toMatch(/^ckpush_/);
    expect(created.push?.endpoints).toEqual([
      { kind: "otlp", path: "/api/x/v1/logs", label: "OTLP logs" },
    ]);
    // The hash/prefix NEVER leak into the read DTO.
    expect((created as Record<string, unknown>).pushTokenHash).toBeUndefined();
    expect((created as Record<string, unknown>).pushTokenPrefix).toBeUndefined();

    // Only the hash + display prefix are persisted.
    const [row] = await testDb.db
      .select()
      .from(telemetrySources)
      .where(eq(telemetrySources.id, created.id));
    expect(row!.pushTokenHash).not.toBeNull();
    expect(row!.pushTokenPrefix).toMatch(/^ckpush_/);

    // A single "minted" emission for the new hash.
    expect(pushEmissions).toEqual([
      {
        sourceTypeId: "p.otlp",
        sourceId: created.id,
        tokenHash: row!.pushTokenHash!,
        reason: "minted",
      },
    ]);
  });

  it("rotatePushToken replaces the hash and emits revoked(old) then minted(new)", async () => {
    const { service, pushEmissions } = build(testDb.db);
    const created = await service.createSource({ input: pushInput, user });
    const [before] = await testDb.db
      .select({ hash: telemetrySources.pushTokenHash })
      .from(telemetrySources)
      .where(eq(telemetrySources.id, created.id));
    pushEmissions.length = 0;

    const rotated = await service.rotatePushToken({ id: created.id });
    expect(rotated.token).not.toBe(created.push?.token);
    expect(rotated.token).toMatch(/^ckpush_/);

    const [after] = await testDb.db
      .select({ hash: telemetrySources.pushTokenHash })
      .from(telemetrySources)
      .where(eq(telemetrySources.id, created.id));
    expect(after!.hash).not.toBe(before!.hash);

    // Two emissions IN ORDER: revoke the old hash, then mint the new.
    expect(pushEmissions).toEqual([
      {
        sourceTypeId: "p.otlp",
        sourceId: created.id,
        tokenHash: before!.hash!,
        reason: "revoked",
      },
      {
        sourceTypeId: "p.otlp",
        sourceId: created.id,
        tokenHash: after!.hash!,
        reason: "minted",
      },
    ]);
  });

  it("rotatePushToken rejects a non-push type", async () => {
    const { service } = build(testDb.db);
    const created = await service.createSource({ input: createInput, user });
    await expect(service.rotatePushToken({ id: created.id })).rejects.toThrow(
      /no push endpoint/i,
    );
  });

  it("disabling then re-enabling a push instance emits revoked then minted", async () => {
    const { service, pushEmissions } = build(testDb.db);
    const created = await service.createSource({ input: pushInput, user });
    const [row] = await testDb.db
      .select({ hash: telemetrySources.pushTokenHash })
      .from(telemetrySources)
      .where(eq(telemetrySources.id, created.id));
    const hash = row!.hash!;
    pushEmissions.length = 0;

    await service.updateSource({ id: created.id, body: { enabled: false }, user });
    await service.updateSource({ id: created.id, body: { enabled: true }, user });

    expect(pushEmissions).toEqual([
      { sourceTypeId: "p.otlp", sourceId: created.id, tokenHash: hash, reason: "revoked" },
      { sourceTypeId: "p.otlp", sourceId: created.id, tokenHash: hash, reason: "minted" },
    ]);
  });

  it("an update that does NOT change enabled emits no push invalidation", async () => {
    const { service, pushEmissions } = build(testDb.db);
    const created = await service.createSource({ input: pushInput, user });
    pushEmissions.length = 0;
    await service.updateSource({
      id: created.id,
      body: { name: "Renamed" },
      user,
    });
    expect(pushEmissions).toEqual([]);
  });

  it("deleting a push instance revokes its current hash", async () => {
    const { service, pushEmissions } = build(testDb.db);
    const created = await service.createSource({ input: pushInput, user });
    const [row] = await testDb.db
      .select({ hash: telemetrySources.pushTokenHash })
      .from(telemetrySources)
      .where(eq(telemetrySources.id, created.id));
    pushEmissions.length = 0;

    await service.deleteSource({ id: created.id });
    expect(pushEmissions).toEqual([
      {
        sourceTypeId: "p.otlp",
        sourceId: created.id,
        tokenHash: row!.hash!,
        reason: "revoked",
      },
    ]);
  });

  it("a binding change emits exactly one revoked for the current hash", async () => {
    const { service, pushEmissions } = build(testDb.db);
    const created = await service.createSource({ input: pushInput, user });
    const [row] = await testDb.db
      .select({ hash: telemetrySources.pushTokenHash })
      .from(telemetrySources)
      .where(eq(telemetrySources.id, created.id));
    pushEmissions.length = 0;

    // Re-bind the logs signal from stream-1 to stream-2 (enabled unchanged).
    await service.updateSource({
      id: created.id,
      body: { bindings: [{ signal: "logs", streamId: "stream-2" }] },
      user,
    });
    expect(pushEmissions).toEqual([
      {
        sourceTypeId: "p.otlp",
        sourceId: created.id,
        tokenHash: row!.hash!,
        reason: "revoked",
      },
    ]);
  });

  it("re-passing the SAME bindings emits no push invalidation", async () => {
    const { service, pushEmissions } = build(testDb.db);
    const created = await service.createSource({ input: pushInput, user });
    pushEmissions.length = 0;
    await service.updateSource({
      id: created.id,
      body: { bindings: [{ signal: "logs", streamId: "stream-1" }] },
      user,
    });
    expect(pushEmissions).toEqual([]);
  });

  it("a binding change on a NON-push type emits nothing", async () => {
    const { service, pushEmissions } = build(testDb.db);
    const created = await service.createSource({ input: createInput, user }); // p.vendor
    pushEmissions.length = 0;
    await service.updateSource({
      id: created.id,
      body: { bindings: [{ signal: "logs", streamId: "stream-2" }] },
      user,
    });
    expect(pushEmissions).toEqual([]);
  });

  // ==========================================================================
  // STREAM-DELETION CASCADE (handleStreamDeleted)
  // ==========================================================================

  it("handleStreamDeleted fully deletes a source whose only binding was that stream", async () => {
    const { service, secretStore, unscheduled, deletedGrants } = build(testDb.db);
    // p.vendor carries a secret (apiToken) + a webhook, bound to stream-del.
    const created = await service.createSource({
      input: {
        ...createInput,
        bindings: [{ signal: "logs" as const, streamId: "stream-del" }],
      },
      user,
    });
    expect(secretStore.size).toBeGreaterThan(0);

    await service.handleStreamDeleted({ signal: "logs", streamId: "stream-del" });

    // Row gone, secrets cleared, unschedule ran, team grants deleted.
    const rows = await testDb.db.select().from(telemetrySources);
    expect(rows).toHaveLength(0);
    expect(secretStore.size).toBe(0);
    expect(unscheduled).toContain(created.id);
    expect(deletedGrants).toEqual([
      { objectType: telemetryResourceTypes.source, objectId: created.id },
    ]);
  });

  it("deleteSource deletes the source's team grants", async () => {
    const { service, deletedGrants } = build(testDb.db);
    const created = await service.createSource({ input: createInput, user });
    await service.deleteSource({ id: created.id });
    expect(deletedGrants).toEqual([
      { objectType: telemetryResourceTypes.source, objectId: created.id },
    ]);
  });

  it("handleStreamDeleted emits a push revoked when the orphaned source had a token", async () => {
    const { service, pushEmissions } = build(testDb.db);
    const created = await service.createSource({
      input: {
        ...pushInput,
        bindings: [{ signal: "logs" as const, streamId: "stream-del" }],
      },
      user,
    });
    const [row] = await testDb.db
      .select({ hash: telemetrySources.pushTokenHash })
      .from(telemetrySources)
      .where(eq(telemetrySources.id, created.id));
    pushEmissions.length = 0;

    await service.handleStreamDeleted({ signal: "logs", streamId: "stream-del" });

    expect(await testDb.db.select().from(telemetrySources)).toHaveLength(0);
    expect(pushEmissions).toEqual([
      {
        sourceTypeId: "p.otlp",
        sourceId: created.id,
        tokenHash: row!.hash!,
        reason: "revoked",
      },
    ]);
  });

  it("handleStreamDeleted keeps other bindings and evicts the push verdict", async () => {
    const { service, pushEmissions, scheduled, deletedGrants } = build(testDb.db);
    const created = await service.createSource({
      input: {
        sourceTypeId: "p.otlp-multi",
        name: "Multi",
        config: {},
        bindings: [
          { signal: "logs" as const, streamId: "stream-del" },
          { signal: "metrics" as const, streamId: "stream-keep" },
        ],
        enabled: true,
      },
      user,
    });
    const [row] = await testDb.db
      .select({ hash: telemetrySources.pushTokenHash })
      .from(telemetrySources)
      .where(eq(telemetrySources.id, created.id));
    pushEmissions.length = 0;
    scheduled.length = 0;

    await service.handleStreamDeleted({ signal: "logs", streamId: "stream-del" });

    // Row survives with only the metrics binding; verdict evicted; re-scheduled.
    const [after] = await testDb.db
      .select()
      .from(telemetrySources)
      .where(eq(telemetrySources.id, created.id));
    expect(after!.bindings).toEqual([
      { signal: "metrics", streamId: "stream-keep" },
    ]);
    expect(pushEmissions).toEqual([
      {
        sourceTypeId: "p.otlp-multi",
        sourceId: created.id,
        tokenHash: row!.hash!,
        reason: "revoked",
      },
    ]);
    expect(scheduled).toContain(created.id);
    // The source survives, so its grants must NOT be deleted.
    expect(deletedGrants).toEqual([]);
  });

  it("handleStreamDeleted with a non-matching stream is a no-op", async () => {
    const { service, pushEmissions, unscheduled, scheduled } = build(testDb.db);
    const created = await service.createSource({ input: pushInput, user });
    pushEmissions.length = 0;
    unscheduled.length = 0;
    scheduled.length = 0;

    await service.handleStreamDeleted({ signal: "logs", streamId: "nope" });

    // Nothing touched.
    const [after] = await testDb.db
      .select()
      .from(telemetrySources)
      .where(eq(telemetrySources.id, created.id));
    expect(after!.bindings).toEqual([{ signal: "logs", streamId: "stream-1" }]);
    expect(pushEmissions).toEqual([]);
    expect(unscheduled).toEqual([]);
    expect(scheduled).toEqual([]);
  });

  it("update keeps an omitted secret (regression) and resolveRunnableConfig round-trips it", async () => {
    const { service } = build(testDb.db);
    const created = await service.createSource({ input: createInput, user });

    const updated = await service.updateSource({
      id: created.id,
      body: { config: { url: "https://vendor-2" } },
      user,
    });
    expect(updated.config).toEqual({ url: "https://vendor-2" });
    expect(updated.storedSecretFields).toEqual(["apiToken"]);

    const [row] = await testDb.db
      .select()
      .from(telemetrySources)
      .where(eq(telemetrySources.id, created.id));
    const resolved = await service.resolveRunnableConfig({
      sourceId: created.id,
      sourceTypeId: "p.vendor",
      config: row!.config,
    });
    expect(resolved).toEqual({ url: "https://vendor-2", apiToken: "secret-value" });
  });

  it("the SECRET_CLEAR_SENTINEL clears the stored secret", async () => {
    const { service, secretStore } = build(testDb.db);
    const created = await service.createSource({ input: createInput, user });
    const updated = await service.updateSource({
      id: created.id,
      body: { config: { url: "https://vendor", apiToken: SECRET_CLEAR_SENTINEL } },
      user,
    });
    expect(updated.storedSecretFields).toEqual([]);
    expect([...secretStore.values()]).not.toContain("secret-value");
  });

  const captureInput = {
    sourceTypeId: "p.capture",
    name: "Cap",
    config: { url: "https://vendor", apiToken: "stored-secret" },
    bindings: [{ signal: "logs" as const, streamId: "stream-1" }],
    enabled: true,
  };

  it("runConfigTest: a cleared secret (sentinel) neither leaks nor pulls the stored secret", async () => {
    const { service } = build(testDb.db);
    const created = await service.createSource({ input: captureInput, user });

    capturedTestConfig = undefined;
    const result = await service.runConfigTest({
      sourceTypeId: "p.capture",
      sourceId: created.id,
      config: { url: "https://vendor", apiToken: SECRET_CLEAR_SENTINEL },
      user,
    });

    expect(result.ok).toBe(true);
    // The cleared field is ABSENT from the executed config: not the sentinel
    // string, and NOT refilled from the stored secret.
    expect(capturedTestConfig).toEqual({ url: "https://vendor" });
  });

  it("runConfigTest: an OMITTED secret still merges the stored value (control)", async () => {
    const { service } = build(testDb.db);
    const created = await service.createSource({ input: captureInput, user });

    capturedTestConfig = undefined;
    await service.runConfigTest({
      sourceTypeId: "p.capture",
      sourceId: created.id,
      config: { url: "https://vendor" },
      user,
    });

    expect(capturedTestConfig).toEqual({
      url: "https://vendor",
      apiToken: "stored-secret",
    });
  });

  it("clamps the interval to the type minimum", async () => {
    const { service } = build(testDb.db);
    const created = await service.createSource({
      input: { ...createInput, intervalSeconds: 5 },
      user,
    });
    expect(created.intervalSeconds).toBe(30);
  });

  it("rejects a satelliteId for a type that does not support satellites", async () => {
    const { service } = build(testDb.db);
    await expect(
      service.createSource({
        input: { ...createInput, satelliteId: "sat-1" },
        user,
      }),
    ).rejects.toThrow(/satellite/i);
  });

  const satelliteInput = {
    sourceTypeId: "p.edge",
    name: "Edge logs",
    config: { url: "https://edge" },
    bindings: [{ signal: "logs" as const, streamId: "stream-1" }],
    enabled: true,
  };

  it("authorizes the satellite binding on create and notifies that satellite", async () => {
    const { service, bindableCalls, notified } = build(testDb.db);
    const created = await service.createSource({
      input: { ...satelliteInput, satelliteId: "sat-1" },
      user,
    });
    expect(created.satelliteId).toBe("sat-1");
    expect(bindableCalls).toEqual(["sat-1"]);
    expect(notified).toEqual(["sat-1"]);
  });

  it("rejects create when the satellite-binding gate denies", async () => {
    const { service } = build(testDb.db, {
      bindable: async () => {
        throw new Error("denied");
      },
    });
    await expect(
      service.createSource({
        input: { ...satelliteInput, satelliteId: "sat-x" },
        user,
      }),
    ).rejects.toThrow(/denied/);
    // Nothing persisted when the gate rejects.
    const rows = await testDb.db.select().from(telemetrySources);
    expect(rows).toHaveLength(0);
  });

  it("notifies BOTH old and new satellite on a rebind", async () => {
    const { service, notified } = build(testDb.db);
    const created = await service.createSource({
      input: { ...satelliteInput, satelliteId: "sat-1" },
      user,
    });
    notified.length = 0;
    await service.updateSource({
      id: created.id,
      body: { satelliteId: "sat-2" },
      user,
    });
    expect(new Set(notified)).toEqual(new Set(["sat-1", "sat-2"]));
  });

  it("delete notifies the bound satellite", async () => {
    const { service, notified } = build(testDb.db);
    const created = await service.createSource({
      input: { ...satelliteInput, satelliteId: "sat-1" },
      user,
    });
    notified.length = 0;
    await service.deleteSource({ id: created.id });
    expect(notified).toEqual(["sat-1"]);
  });

  it("delete removes the row and its stored secrets", async () => {
    const { service, secretStore } = build(testDb.db);
    const created = await service.createSource({ input: createInput, user });
    await service.deleteSource({ id: created.id });
    expect(secretStore.size).toBe(0);
    const rows = await testDb.db.select().from(telemetrySources);
    expect(rows).toHaveLength(0);
  });

  it("listSources filters by streamId and omits secrets", async () => {
    const { service } = build(testDb.db);
    await service.createSource({ input: createInput, user });
    const matched = await service.listSources({ streamId: "stream-1" });
    expect(matched.sources).toHaveLength(1);
    expect(matched.sources[0]!.config).toEqual({ url: "https://vendor" });
    const none = await service.listSources({ streamId: "other" });
    expect(none.sources).toHaveLength(0);
  });
  // ---------------------------------------------------------------------------
  // RESOURCE LIFECYCLE (core.resource.created / updated / deleted)
  // ---------------------------------------------------------------------------

  it("createSource announces core.resource.created with the new id", async () => {
    const { service, lifecycle } = build(testDb.db);
    const created = await service.createSource({ input: createInput, user });
    expect(lifecycle).toEqual([
      {
        hookId: "core.resource.created",
        payload: { resourceType: telemetryResourceTypes.source, ids: [created.id] },
      },
    ]);
  });

  it("a failing createSource announces nothing", async () => {
    const { service, lifecycle } = build(testDb.db);
    await expect(
      service.createSource({
        input: { ...createInput, sourceTypeId: "p.unknown" },
        user,
      }),
    ).rejects.toThrow();
    expect(lifecycle).toEqual([]);
  });

  it("updateSource announces core.resource.updated with the changed fields", async () => {
    const { service, lifecycle } = build(testDb.db);
    const created = await service.createSource({ input: createInput, user });
    lifecycle.length = 0;
    await service.updateSource({ id: created.id, body: { name: "Renamed" }, user });
    expect(lifecycle).toEqual([
      {
        hookId: "core.resource.updated",
        payload: {
          resourceType: telemetryResourceTypes.source,
          ids: [created.id],
          changedFields: ["name"],
        },
      },
    ]);
  });

  it("updateSource on a missing source announces nothing", async () => {
    const { service, lifecycle } = build(testDb.db);
    await expect(
      service.updateSource({ id: crypto.randomUUID(), body: { name: "x" }, user }),
    ).rejects.toThrow();
    expect(lifecycle).toEqual([]);
  });

  it("deleteSource announces core.resource.deleted; a missing id announces nothing", async () => {
    const { service, lifecycle } = build(testDb.db);
    const created = await service.createSource({ input: createInput, user });
    lifecycle.length = 0;
    await expect(service.deleteSource({ id: crypto.randomUUID() })).rejects.toThrow();
    expect(lifecycle).toEqual([]);
    await service.deleteSource({ id: created.id });
    expect(lifecycle).toEqual([
      {
        hookId: "core.resource.deleted",
        payload: { resourceType: telemetryResourceTypes.source, ids: [created.id] },
      },
    ]);
  });

  it("rotating a webhook secret or push token announces an update of that field", async () => {
    const { service, lifecycle } = build(testDb.db);
    const hook = await service.createSource({ input: createInput, user });
    const push = await service.createSource({ input: pushInput, user });
    lifecycle.length = 0;
    await service.rotateWebhookSecret({ id: hook.id });
    await service.rotatePushToken({ id: push.id });
    expect(lifecycle.map((entry) => entry.payload)).toEqual([
      {
        resourceType: telemetryResourceTypes.source,
        ids: [hook.id],
        changedFields: ["webhookSecret"],
      },
      {
        resourceType: telemetryResourceTypes.source,
        ids: [push.id],
        changedFields: ["pushToken"],
      },
    ]);
  });

  it("the stream-deletion cascade announces deleted for purged sources and updated for unbound ones", async () => {
    const { service, lifecycle } = build(testDb.db);
    const purged = await service.createSource({
      input: {
        ...pushInput,
        bindings: [{ signal: "logs" as const, streamId: "stream-del" }],
      },
      user,
    });
    const kept = await service.createSource({
      input: {
        sourceTypeId: "p.otlp-multi",
        name: "Multi",
        config: {},
        bindings: [
          { signal: "logs" as const, streamId: "stream-del" },
          { signal: "metrics" as const, streamId: "stream-keep" },
        ],
        enabled: true,
      },
      user,
    });
    lifecycle.length = 0;
    await service.handleStreamDeleted({ signal: "logs", streamId: "stream-del" });
    expect(lifecycle).toHaveLength(2);
    expect(lifecycle).toContainEqual({
      hookId: "core.resource.deleted",
      payload: { resourceType: telemetryResourceTypes.source, ids: [purged.id] },
    });
    expect(lifecycle).toContainEqual({
      hookId: "core.resource.updated",
      payload: {
        resourceType: telemetryResourceTypes.source,
        ids: [kept.id],
        changedFields: ["bindings"],
      },
    });
  });

  // ---------------------------------------------------------------------------
  // TRANSACTIONAL OUTBOX: the lifecycle event commits or rolls back WITH the write
  // ---------------------------------------------------------------------------

  /** Whether `id` is visible on a connection OTHER than the open write transaction. */
  async function rowVisible(id: string): Promise<boolean> {
    const rows = await testDb.db
      .select({ id: telemetrySources.id })
      .from(telemetrySources)
      .where(eq(telemetrySources.id, id));
    return rows.length > 0;
  }

  it("records created/updated/deleted through the write's own open transaction", async () => {
    const seen: Array<{ hookId: string; hasTx: boolean; visible: boolean }> = [];
    let probeId: string | undefined;
    const { service } = build(testDb.db, {
      onLifecycle: async ({ hookId, payload, tx }) => {
        const [id] = (payload as { ids: string[] }).ids;
        probeId = id;
        seen.push({
          hookId,
          hasTx: typeof (tx as { execute?: unknown } | undefined)?.execute === "function",
          // The row written by THIS transaction is not yet visible to a second
          // connection: the event is recorded before the commit.
          visible: await rowVisible(id!),
        });
      },
    });

    const created = await service.createSource({ input: createInput, user });
    expect(seen.at(-1)).toEqual({ hookId: "core.resource.created", hasTx: true, visible: false });
    expect(probeId).toBe(created.id);
    expect(await rowVisible(created.id)).toBe(true);

    await service.updateSource({ id: created.id, body: { name: "Renamed" }, user });
    expect(seen.at(-1)?.hookId).toBe("core.resource.updated");
    expect(seen.at(-1)?.hasTx).toBe(true);

    await service.deleteSource({ id: created.id });
    // The delete is uncommitted at emit time: the row is still visible elsewhere.
    expect(seen.at(-1)).toEqual({ hookId: "core.resource.deleted", hasTx: true, visible: true });
    expect(await rowVisible(created.id)).toBe(false);
  });

  it("rolls the create back when the lifecycle event cannot be recorded", async () => {
    const { service, scheduled } = build(testDb.db, {
      onLifecycle: async () => {
        throw new Error("outbox insert failed");
      },
    });

    await expect(service.createSource({ input: createInput, user })).rejects.toThrow(
      "outbox insert failed",
    );

    expect(await testDb.db.select().from(telemetrySources)).toHaveLength(0);
    // Post-commit side effects never ran for the rolled-back write.
    expect(scheduled).toEqual([]);
  });

  it("rolls the update, delete and rotations back when the lifecycle event cannot be recorded", async () => {
    let failing = false;
    const { service, unscheduled, deletedGrants } = build(testDb.db, {
      onLifecycle: async () => {
        if (failing) throw new Error("outbox insert failed");
      },
    });
    const hook = await service.createSource({ input: createInput, user });
    const push = await service.createSource({ input: pushInput, user });
    const [hookBefore] = await testDb.db
      .select()
      .from(telemetrySources)
      .where(eq(telemetrySources.id, hook.id));
    const [pushBefore] = await testDb.db
      .select()
      .from(telemetrySources)
      .where(eq(telemetrySources.id, push.id));
    failing = true;

    await expect(
      service.updateSource({ id: hook.id, body: { name: "Renamed" }, user }),
    ).rejects.toThrow("outbox insert failed");
    await expect(service.rotateWebhookSecret({ id: hook.id })).rejects.toThrow(
      "outbox insert failed",
    );
    await expect(service.rotatePushToken({ id: push.id })).rejects.toThrow(
      "outbox insert failed",
    );
    await expect(service.deleteSource({ id: hook.id })).rejects.toThrow(
      "outbox insert failed",
    );

    const [hookAfter] = await testDb.db
      .select()
      .from(telemetrySources)
      .where(eq(telemetrySources.id, hook.id));
    const [pushAfter] = await testDb.db
      .select()
      .from(telemetrySources)
      .where(eq(telemetrySources.id, push.id));
    expect(hookAfter).toEqual(hookBefore!);
    expect(pushAfter).toEqual(pushBefore!);
    // The delete's post-commit cleanup (unschedule, grant cleanup) never ran.
    expect(unscheduled).toEqual([]);
    expect(deletedGrants).toEqual([]);
  });

  it("rolls the stream-deletion cascade back per source when the event cannot be recorded", async () => {
    let failing = false;
    const { service } = build(testDb.db, {
      onLifecycle: async () => {
        if (failing) throw new Error("outbox insert failed");
      },
    });
    const source = await service.createSource({
      input: {
        ...pushInput,
        bindings: [{ signal: "logs" as const, streamId: "stream-del" }],
      },
      user,
    });
    failing = true;

    await expect(
      service.handleStreamDeleted({ signal: "logs", streamId: "stream-del" }),
    ).rejects.toThrow("outbox insert failed");

    expect(await rowVisible(source.id)).toBe(true);
  });

  describe("secrets a caller may not use", () => {
    /** Reaches the source through a team grant: no global rule at all. */
    const teamUser: AuthUser = { type: "user", id: "u2", accessRules: [] };
    const reference = "${{ secrets.PROD }}";

    it("a stored secret is neither tested nor saved with another address", async () => {
      const { service } = build(testDb.db);
      const created = await service.createSource({ input: captureInput, user });
      const elsewhere = { url: "https://elsewhere" };

      capturedTestConfig = undefined;
      await expect(
        service.runConfigTest({
          sourceTypeId: "p.capture",
          sourceId: created.id,
          config: elsewhere,
          user: teamUser,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(capturedTestConfig).toBeUndefined();
      await expect(
        service.updateSource({ id: created.id, body: { config: elsewhere }, user: teamUser }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect((await service.getSource({ id: created.id })).config).toEqual({
        url: "https://vendor",
      });

      // The saved address, and a secret typed for the new one, stay possible.
      const saved = { sourceTypeId: "p.capture", sourceId: created.id, user: teamUser };
      expect(
        (await service.runConfigTest({ ...saved, config: { url: "https://vendor" } })).ok,
      ).toBe(true);
      expect(
        (await service.runConfigTest({ ...saved, config: { ...elsewhere, apiToken: "own" } })).ok,
      ).toBe(true);
    });

    it("a new reference is refused for a test, a create and an update", async () => {
      const { service, secretStore } = build(testDb.db);
      const config = { url: "https://elsewhere", apiToken: reference };
      capturedTestConfig = undefined;
      await expect(
        service.runConfigTest({ sourceTypeId: "p.capture", config, user: teamUser }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(capturedTestConfig).toBeUndefined();
      await expect(
        service.createSource({ input: { ...captureInput, config }, user: teamUser }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(await testDb.db.select().from(telemetrySources)).toEqual([]);

      const created = await service.createSource({ input: captureInput, user });
      await expect(
        service.updateSource({ id: created.id, body: { config }, user: teamUser }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect([...secretStore.values()]).toContain("stored-secret");
    });

    it("a reference an older release put into the secret store counts as that reference", async () => {
      const { service, internalSecrets } = build(testDb.db);
      const created = await service.createSource({ input: captureInput, user });
      await internalSecrets.set({
        parts: sourceSecretKeyParts({ sourceId: created.id, field: "apiToken" }),
        value: reference,
      });
      const update = (config: Record<string, unknown>) =>
        service.updateSource({ id: created.id, body: { config }, user: teamUser });
      await expect(update({ url: "https://elsewhere" })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(
        update({ url: "https://elsewhere", apiToken: reference }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect((await update({ url: "https://vendor", apiToken: reference })).config).toEqual({
        url: "https://vendor",
        apiToken: reference,
      });
    });

    it("a source is only tested as the type it is", async () => {
      const { service } = build(testDb.db);
      const created = await service.createSource({ input: createInput, user });
      await expect(
        service.runConfigTest({
          sourceTypeId: "p.capture",
          sourceId: created.id,
          config: { url: "https://vendor" },
          user,
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });
  });

  it("a secret reference stays in the row, where secret usage finds it", async () => {
    const { service, secretStore } = build(testDb.db);
    const reference = "${{ secrets.TOK }}";
    const created = await service.createSource({ input: captureInput, user });
    const withReference = await service.updateSource({
      id: created.id,
      body: { config: { url: "https://vendor", apiToken: reference } },
      user,
    });
    expect(withReference.storedSecretFields).toEqual([]);
    expect([...secretStore.values()]).not.toContain("stored-secret");
    const usages = await createTelemetrySecretReferenceContributor({
      db: testDb.db,
    }).listReferences({ secretNames: ["TOK"] });
    expect(usages.map(({ secretName }) => secretName)).toEqual(["TOK"]);

    // Left blank, it is kept like any other secret.
    const kept = await service.updateSource({
      id: created.id,
      body: { config: { url: "https://vendor", apiToken: "" } },
      user,
    });
    expect(kept.config).toEqual({ url: "https://vendor", apiToken: reference });
  });

  it("the upgrade moves references out of the secret store and leaves values in it", async () => {
    const { service, sourceRegistry, internalSecrets, secretStore } = build(testDb.db);
    const plain = await service.createSource({ input: captureInput, user });
    const reference = await service.createSource({ input: captureInput, user });
    await internalSecrets.set({
      parts: sourceSecretKeyParts({ sourceId: reference.id, field: "apiToken" }),
      value: "${{ secrets.TOK }}",
    });
    const run = () =>
      moveClearSourceSecrets({
        db: testDb.db,
        sourceRegistry,
        internalSecrets,
        advisoryLock: { tryAcquire: async () => ({ release: async () => {} }) },
        logger: createMockLogger(),
      });
    expect(await run()).toEqual([reference.id]);
    expect(await run()).toEqual([]);
    expect((await service.getSource({ id: reference.id })).config["apiToken"]).toBe(
      "${{ secrets.TOK }}",
    );
    expect((await service.getSource({ id: plain.id })).storedSecretFields).toEqual(["apiToken"]);
    expect([...secretStore.values()]).toEqual(["stored-secret"]);
  });

  it("a derive source needs manage on the stream it reads", async () => {
    const { service } = build(testDb.db, { manageableLogStreams: ["mine"] });
    const input = {
      sourceTypeId: "p.derive",
      name: "Derived",
      config: { inputStreamId: "theirs" },
      bindings: [{ signal: "metrics" as const, streamId: "my-metrics" }],
      enabled: true,
    };
    await expect(service.createSource({ input, user })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const created = await service.createSource({
      input: { ...input, config: { inputStreamId: "mine" } },
      user,
    });
    await expect(
      service.updateSource({
        id: created.id,
        body: { config: { inputStreamId: "theirs" } },
        user,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Whoever may edit the source, but not its input stream, can still save it.
    const { service: other } = build(testDb.db, { manageableLogStreams: [] });
    await other.updateSource({
      id: created.id,
      body: { name: "Renamed", config: { inputStreamId: "mine" } },
      user,
    });
    // But not send its records to another stream, with or without the config.
    const elsewhere = [{ signal: "metrics" as const, streamId: "other-metrics" }];
    for (const body of [
      { bindings: elsewhere },
      { bindings: [...input.bindings, ...elsewhere] },
      { bindings: elsewhere, config: { inputStreamId: "mine" } },
    ]) {
      await expect(
        other.updateSource({ id: created.id, body, user }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect((await other.getSource({ id: created.id })).bindings).toMatchObject(input.bindings);
    await other.updateSource({ id: created.id, body: { bindings: input.bindings }, user });
    await service.updateSource({ id: created.id, body: { bindings: elsewhere }, user });
  });

  it("a type with its own verification gets its deliveries, also with a new secret", async () => {
    const { service, sourceRegistry, internalSecrets } = build(testDb.db);
    const created = await service.createSource({
      input: { ...createInput, sourceTypeId: "p.verifiedhook", config: {} },
      user,
    });
    const store = createSourceSecretStore({ internalSecrets });
    const handler = createWebhookHandler({
      loadSource: async (id) => {
        const [row] = await testDb.db
          .select()
          .from(telemetrySources)
          .where(eq(telemetrySources.id, id));
        return row ?? null;
      },
      sourceRegistry,
      sinkRegistry: sinkRegistry(),
      resolveRunnableConfig: (input) => service.resolveRunnableConfig(input),
      webhookKit: createSourceTokenKit({ prefix: "ckwh_" }),
      recordDelivery: async () => {},
      resolveWebhookSecret: (sourceId) => store.resolveWebhookSecret({ sourceId }),
      markSignatureUnverifiable: async () => {},
      rateLimiter: new RateLimiter(),
      logger: createMockLogger(),
    });
    const deliver = async (key: string) => {
      const response = await handler(
        new Request(`https://checkstack.example${created.webhook!.path}`, {
          method: "POST",
          headers: { "x-key": key },
          body: "{}",
        }),
      );
      return response.status;
    };
    expect(await deliver(created.webhook!.secret)).toBe(202);
    const next = await service.rotateWebhookSecret({ id: created.id });
    expect(await deliver(next.secret)).toBe(202);
    expect(await deliver(created.webhook!.secret)).toBe(401);
  });

  it("a test that hangs ends with its time limit", async () => {
    const { service } = build(testDb.db);
    const result = await service.runConfigTest({
      sourceTypeId: "p.stalled",
      config: {},
      user,
    });
    expect(result).toMatchObject({
      ok: false,
      message: "Timed out waiting for the server.",
    });
  });

  it("deleting a satellite marks its sources as failing", async () => {
    const { service } = build(testDb.db);
    const input = { ...createInput, sourceTypeId: "p.edge", config: { url: "https://x" } };
    const on = await service.createSource({ input: { ...input, satelliteId: "gone" }, user });
    const off = await service.createSource({
      input: { ...input, satelliteId: "gone", enabled: false },
      user,
    });
    const other = await service.createSource({ input: { ...input, satelliteId: "kept" }, user });
    const reported: unknown[] = [];
    await createSatelliteRemovedHandler({
      db: testDb.db,
      reportHealth: async (event) => void reported.push(event),
      logger: createMockLogger(),
    })({ satelliteId: "gone" });
    expect(reported).toEqual([
      {
        sourceId: on.id,
        condition: "failing",
        consecutiveFailures: 3,
        error: SATELLITE_REMOVED_ERROR,
      },
    ]);
    const state = async (id: string) => {
      const { lastError, satelliteId } = await service.getSource({ id });
      return { lastError, satelliteId };
    };
    expect(await state(on.id)).toEqual({ lastError: SATELLITE_REMOVED_ERROR, satelliteId: "gone" });
    expect(await state(off.id)).toEqual({ lastError: SATELLITE_REMOVED_ERROR, satelliteId: "gone" });
    expect(await state(other.id)).toEqual({ lastError: null, satelliteId: "kept" });
  });

  it("the upgrade marks sources of satellites that are gone, once", async () => {
    const { service } = build(testDb.db);
    const input = { ...createInput, sourceTypeId: "p.edge", config: { url: "https://x" } };
    await service.createSource({ input: { ...input, satelliteId: "gone-before" }, user });
    await service.createSource({ input: { ...input, satelliteId: "still-there" }, user });
    const reported: string[] = [];
    const satelliteRemoved = createSatelliteRemovedHandler({
      db: testDb.db,
      reportHealth: async ({ sourceId }) => void reported.push(sourceId),
      logger: createMockLogger(),
    });
    const all = await testDb.db
      .selectDistinct({ id: telemetrySources.satelliteId })
      .from(telemetrySources);
    const run = (listSatelliteIds: () => Promise<string[]>) =>
      markSourcesOfMissingSatellites({ db: testDb.db, listSatelliteIds, satelliteRemoved });

    await expect(
      run(async () => {
        throw new Error("satellite plugin unreachable");
      }),
    ).rejects.toThrow("unreachable");
    expect(reported).toEqual([]);

    const listed = async () =>
      all.flatMap(({ id }) => (id === null || id === "gone-before" ? [] : [id]));
    await run(listed);
    expect(reported).toHaveLength(1);
    await run(listed);
    expect(reported).toHaveLength(1);
  });
});
