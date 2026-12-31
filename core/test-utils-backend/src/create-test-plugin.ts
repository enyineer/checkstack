import { assertHookEmittable, assertNoContractIssues, assertRouterGuarded, createPluginEnv, createSettingsService, hostServices, validatePluginContract } from "@checkstack/backend-api/host";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  contributionHandle,
  coreServices,
  implementContract,
  mergeConfigSecrets,
  redactConfigSecrets,
  type ResolvedJobNames,
  eraseWorker,
  type ErasedWorker,
  type BackendPlugin,
  type ClientsSpec,
  type ConfigService,
  type ExtensionPoint,
  type HookSubscribeOptions,
  type JobDefinition,
  type RegisterResourceOptions,
  type CleanupHandler,
  type PluginReadinessCheck,
  type ResourceRuntime,
  type RpcService,
  type SafeDatabase,
  type ServiceRef,
  type ShutdownHook,
  type UserDeletedContext,
  type WorkerDefinition,
  type WorkerHandle,
  type WorkOutcome,
} from "@checkstack/backend-api";
import { clientDefinitionOf, checkContribution, createJobClaims, isOptionalClient } from "@checkstack/backend-api/host";
import { testPluginMetadata, type Versioned } from "@checkstack/common";
import { pluginError } from "@checkstack/common/host";
import { z } from "zod";
import type {
  AccessRule,
  CapabilityDefinition,
  PluginMetadata,
  ResourceDefinition,
  ResourceLevels,
  SettingsDefinition,
  Hook,
} from "@checkstack/common";
import type { AnyContractRouter } from "@orpc/contract";
import { createFakeAuth } from "./fake-auth";
import { createMockDb } from "./mock-db";
import { createMockEventBus } from "./mock-event-bus";
import { createMockFetch } from "./mock-fetch";
import { createMockLogger } from "./mock-logger";
import { createFakeCacheManager } from "./fake-cache-manager";
import { createMockQueueManager } from "./mock-queue-factory";
import { createMockRpcClient, type MockApi } from "./mock-rpc-client";
import { createMockSignalService } from "./mock-signal-service";
import { createRecordingProxy } from "@checkstack/backend-api/host/recording-proxy";

/** A service a test supplies in place of the default fake. */
export interface ServiceProvision {
  ref: ServiceRef<unknown>;
  impl: unknown;
}

/**
 * Supply `impl` for `ref` instead of the default fake. Typed: `impl` must be
 * the service the ref names.
 *
 * @example
 * provideService(coreServices.logger, createMockLogger())
 */
export function provideService<T>(
  ref: ServiceRef<T>,
  impl: T,
): ServiceProvision {
  return { ref, impl };
}

/** A handle a test supplies for an extension point the plugin contributes to. */
export interface ExtensionPointStub {
  ref: ExtensionPoint<unknown>;
  handle: unknown;
}

/**
 * Give the plugin a working handle for an extension point whose methods return
 * a value it uses. Calls are still recorded in `contributions`.
 */
export function stubExtensionPoint<T>(
  ref: ExtensionPoint<T>,
  handle: T,
): ExtensionPointStub {
  return { ref, handle };
}

/** One call a plugin made on an extension point handle. */
export interface Contribution {
  /** The id of the extension point. */
  extensionPoint: string;
  /** The handle method (`register`, `addStrategy`, ...). */
  method: string;
  args: unknown[];
}

/** A router the plugin registered. */
export interface CapturedRouter {
  router: unknown;
  contract: AnyContractRouter;
  version: number | undefined;
}

/** A `registerSettings` call. */
export interface CapturedSettings {
  definition: SettingsDefinition<never, string, string>;
  options: unknown;
}

const noop = () => {};

/** A `registerResource` call. */
export interface CapturedResource {
  resource: ResourceDefinition<ResourceLevels>;
  options: RegisterResourceOptions | undefined;
  /** What the plugin handed to `registration.provide(...)` in `init`. */
  runtime: ResourceRuntime | undefined;
  /** How often `registration.linksChanged()` ran. */
  linksChangedCount: number;
  /** Every `registration.beforeLinksChange(...)` call, in order. */
  linkEdits: Array<{ id: string; parentIds: readonly string[] }>;
}

/** A worker the plugin registered, with the jobs enqueued on it. */
export interface CapturedWorker {
  /** The worker's id and persisted names (its typed handler is behind `worker`). */
  definition: Pick<WorkerDefinition<unknown>, "id" | "names" | "retries">;
  /** The worker erased the way the host erases it: parses, then handles. */
  worker: ErasedWorker;
  /** The persisted queue, group and job key the framework would derive. */
  names: ResolvedJobNames;
  /** Every payload `handle.enqueue(...)` received, in order. */
  enqueued: unknown[];
}

/** What `registerInit` declared. */
export interface InitDeclaration {
  /** Names of the service dependencies. */
  deps: string[];
  /** Names of the typed cross-plugin clients. */
  clients: string[];
  /** Whether a database schema was declared. */
  hasSchema: boolean;
  /** The extension points `contributes` names (by id). */
  contributes: string[];
  hasAfterPluginsReady: boolean;
}

export interface TestPluginOptions {
  plugin: BackendPlugin;
  /**
   * The database the plugin receives, typically a `createMockDb()` whose
   * query chains the test stubs. Defaults to a fresh `createMockDb()`; read it
   * back with `services.get(coreServices.database)`.
   */
  database?: object;
  /** Replace default fakes (logger, config, queue manager, ...). */
  services?: ServiceProvision[];
  /**
   * The cross-plugin APIs the plugin calls, typed:
   * `[mockApi(CatalogApi, { getSystem: async () => system })]`. Feeds both
   * `registerInit({ clients })` and `coreServices.rpcClient`.
   */
  apis?: ReadonlyArray<MockApi>;
  /**
   * Plugin ids that are NOT installed: an `optional(...)` client of one of them
   * is `undefined` in `init`, as on an instance without that plugin.
   */
  absentPlugins?: string[];
  /** Handles for extension points the plugin contributes to. */
  extensionPoints?: ExtensionPointStub[];
  /**
   * Whether the plugin ships with the platform. The host holds every other
   * plugin to stricter rules (its service and extension point ids start with
   * its plugin id), so a test must know. Defaults to what the package the test
   * runs in says: `false` everywhere but in the Checkstack repository.
   */
  firstParty?: boolean;
  /**
   * What a service the test did not provide does when used. `"throw"` (the
   * default) fails naming the service so a test never silently uses a fake it
   * did not choose; `"record"` answers with a permissive proxy.
   */
  unprovidedServices?: "throw" | "record";
}

type AnyInit = (deps: Record<string, unknown>) => Promise<unknown>;

interface RawInit {
  deps: Record<string, ServiceRef<unknown>>;
  clients: ClientsSpec | undefined;
  schema: unknown;
  contributes: ExtensionPoint<unknown>[];
  init: AnyInit;
  afterPluginsReady:
    | ((deps: Record<string, unknown>) => Promise<void>)
    | undefined;
}

/** The harness `createTestPlugin` returns. */
export interface TestPlugin {
  /** The plugin's metadata. */
  metadata: PluginMetadata;
  /** What `registerInit` declared (undefined when `register` never called it). */
  initDeclaration: InitDeclaration | undefined;
  /** Routers passed to `rpc.registerRouter` (during `register` or `init`). */
  routers: CapturedRouter[];
  /**
   * The router registered by `register`/`init`, typed as the router you built
   * (`typeof router`). `index` picks among several (versioned) routers.
   */
  routerAt<TRouter>(args?: { index?: number }): TRouter;
  /** Scheduled jobs from `registerJob`. */
  jobs: JobDefinition[];
  /** Queue workers from `registerWorker`. */
  workers: CapturedWorker[];
  /** `registerSettings` calls. */
  settings: CapturedSettings[];
  /** Rules from `registerAccessRules`. */
  accessRules: AccessRule[];
  /** `registerResource` calls. */
  resources: CapturedResource[];
  /** Capabilities from `registerCapabilities`. */
  capabilities: CapabilityDefinition[];
  /** Services the plugin offers to others (`registerService`). */
  providedServices: ServiceProvision[];
  /** Every call the plugin made on an extension point handle. */
  contributions: Contribution[];
  /** Extension points this plugin offers (`registerExtensionPoint`), by id. */
  ownedExtensionPoints: string[];
  /** Cleanup handlers (`registerCleanup`), in registration order. */
  cleanups: CleanupHandler[];
  /** Readiness probes (`registerReadinessCheck`). */
  readinessChecks: PluginReadinessCheck[];
  /**
   * Settles when `register` has finished. A plugin with a synchronous
   * `register` is already registered when `createTestPlugin` returns; await
   * this before reading the captured registrations of an async one. The
   * lifecycle methods (`init`, `boot`, ...) wait for it themselves.
   */
  registered: Promise<void>;
  /** Shutdown hooks (`registerShutdownHook`). */
  shutdownHooks: ShutdownHook[];
  /** Hooks emitted by `emitHook` in `afterPluginsReady`. */
  emittedHooks: Array<{ hook: string; payload: unknown }>;
  /** The services `init` receives, by ref id. Fakes are inspectable. */
  services: {
    get<T>(ref: ServiceRef<T>): T;
  };
  /** Every contribution the plugin made to one extension point. */
  contributionsTo(ref: ExtensionPoint<unknown>): Contribution[];
  /**
   * The handle of an extension point THIS plugin offers, as a contributing
   * plugin would get it, so a test can contribute to it.
   */
  extensionPointHandle<T>(args: {
    ref: ExtensionPoint<T>;
    contributor?: PluginMetadata;
  }): T;
  /** Run `init` against the fake services. Returns what `init` returned. */
  init(): Promise<unknown>;
  /** Run `afterPluginsReady` with the value `init` returned. */
  afterPluginsReady(): Promise<void>;
  /** `init()` then `afterPluginsReady()`. */
  boot(): Promise<void>;
  /**
   * Deliver a hook event to the listeners the plugin subscribed with `onHook`
   * in `afterPluginsReady`.
   */
  fireHook<T>(args: { hook: Hook<T>; payload: T }): Promise<void>;
  /** Run a registered job's `run` once. */
  runJob(args: { id: string }): Promise<void>;
  /** Hand a payload to a registered worker's handler. */
  runWorker(args: { id: string; data: unknown;
    /** When the job was due; an old one shows what `staleAfterSeconds` does. */
    dueAt?: Date;
  }): Promise<WorkOutcome>;
  /** Run the `onUserDeleted` handler the plugin registered. */
  deleteUser(args: { userId: string; tx?: UserDeletedContext["tx"] }): Promise<void>;
  /** Run every registered cleanup, last registered first. */
  cleanup(): Promise<void>;
}

/**
 * An in-memory {@link ConfigService} with the production secret semantics (the
 * same `mergeConfigSecrets` / `redactConfigSecrets`, at any depth): a write
 * whose secret is blank or absent keeps the stored one, and a redacted read
 * removes every `secret()`. (Nothing is encrypted.)
 */
export function createMemoryConfig(): ConfigService {
  const rows = new Map<string, Record<string, unknown>>();
  return {
    set: async ({ id, config, data, complete = false }) => {
      const incoming = data as Record<string, unknown>;
      rows.set(
        id,
        complete
          ? { ...incoming }
          : mergeConfigSecrets({
              schema: config.schema,
              incoming: { ...incoming },
              stored: rows.get(id),
            }),
      );
    },
    get: async <T>({ id }: { id: string }) => rows.get(id) as T | undefined,
    getMany: async <T>({
      entries,
    }: {
      entries: ReadonlyArray<{ id: string; config: Versioned<T> }>;
    }) => {
      const found = new Map<string, T>();
      for (const { id } of entries) {
        const row = rows.get(id);
        if (row !== undefined) found.set(id, row as T);
      }
      return found;
    },
    getRedacted: async <T>({
      id,
      config,
    }: {
      id: string;
      config: Versioned<T>;
    }) => {
      const stored = rows.get(id);
      if (stored === undefined) return;
      return redactConfigSecrets({
        schema: config.schema,
        data: stored,
      }) as Partial<T>;
    },
    delete: async ({ id }) => {
      rows.delete(id);
    },
    list: async () => [...rows.keys()],
  };
}

/** Every access rule id a contract names, qualified by its owner. */
function ruleIdsOf(contract: AnyContractRouter): string[] {
  return Object.values(contract as Record<string, unknown>).flatMap(
    (procedure) => {
      const meta = (
        procedure as { "~orpc"?: { meta?: { access?: AccessRule[] } } } | undefined
      )?.["~orpc"]?.meta;
      return (meta?.access ?? []).map((rule) => `${rule.pluginId}.${rule.id}`);
    },
  );
}

function unprovidedService({
  ref,
  mode,
}: {
  ref: ServiceRef<unknown>;
  mode: "throw" | "record";
}): unknown {
  if (mode === "record") return createRecordingProxy();
  const fail = (): never => {
    throw new Error(
      `The test did not provide ${ref.id}. Add provideService(...) to createTestPlugin({ services }).`,
    );
  };
  return new Proxy(function () {}, {
    get(_target, property) {
      // `then` stays undefined so awaiting the service does not call it.
      if (typeof property === "symbol" || property === "then") return;
      return fail;
    },
    apply: fail,
  });
}

/** Refuse a hook payload its schema refuses, as the host does on both ends. */
function parsePayload({
  hook,
  payload,
}: {
  hook: Hook<unknown>;
  payload: unknown;
}): unknown {
  const parsed = hook.payload.safeParse(payload);
  if (parsed.success) return parsed.data;
  throw new Error(
    `Payload of hook "${hook.id}" does not match its schema:\n${z.prettifyError(parsed.error)}`,
  );
}

/** Whether the tests run inside the platform's own repository. */
function runsInCheckstackRepository(): boolean {
  let dir = process.cwd();
  for (;;) {
    const manifest = path.join(dir, "package.json");
    if (existsSync(manifest)) {
      const { name } = JSON.parse(readFileSync(manifest, "utf8")) as {
        name?: string;
      };
      if (name?.startsWith("@checkstack/") || name === "checkstack-monorepo") return true;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
}

/**
 * Run a backend plugin's `register()` and `init()` against fake core services,
 * so a test can assert what the plugin registered and drive its lifecycle
 * without a database, a queue or a running host.
 *
 * `register` runs when this function is called. `init` and `afterPluginsReady`
 * run when the test calls them (or `boot()`), so a test can first inspect what
 * `register` captured.
 *
 * Defaults: a mock logger, a mock database (`createMockDb`), an in-memory
 * config and settings store, a mock queue manager, event bus and signal service,
 * a mock fetch, a fake auth service, an `rpc` service that captures routers
 * (and builds routers through the real `implementContract`), and an
 * `rpcClient` that serves the `apis` you mock. Any other service throws a
 * message naming it when used. Replace a default with `provideService`.
 *
 * @example
 * const t = createTestPlugin({ plugin: stationPlugin });
 * expect(t.routers).toHaveLength(0); // routers register in init
 * await t.init();
 * expect(t.routers[0]?.contract).toBe(stationContract);
 * const router = t.routerAt<ContractRouter<typeof stationContract>>();
 * const output = await callRouter({ procedure: router.listStations, input: {}, as: userPrincipal({ rules: ["*"] }) });
 */
export function createTestPlugin({
  plugin,
  database = createMockDb(),
  services = [],
  apis = [],
  absentPlugins = [],
  extensionPoints = [],
  firstParty = runsInCheckstackRepository(),
  unprovidedServices = "throw",
}: TestPluginOptions): TestPlugin {
  const metadata = plugin.metadata;
  const absent = new Set(absentPlugins);

  const routers: CapturedRouter[] = [];
  const claims = createJobClaims({ pluginId: metadata.pluginId });
  const jobs: JobDefinition[] = [];
  const workers: CapturedWorker[] = [];
  const settings: CapturedSettings[] = [];
  const accessRules: AccessRule[] = [];
  const resources: CapturedResource[] = [];
  const capabilities: CapabilityDefinition[] = [];
  const providedServices: ServiceProvision[] = [];
  const contributions: Contribution[] = [];
  const ownedHandles = new Map<
    string,
    { ref: ExtensionPoint<unknown>; create: (a: { plugin: PluginMetadata }) => unknown }
  >();
  const cleanups: CleanupHandler[] = [];
  const readinessChecks: PluginReadinessCheck[] = [];
  const shutdownHooks: ShutdownHook[] = [];
  const emittedHooks: Array<{ hook: string; payload: unknown }> = [];
  const hookListeners = new Map<string, Array<(payload: never) => Promise<void>>>();
  const workerGroups = new Set<string>();
  let userDeletedHandler:
    | ((context: UserDeletedContext) => Promise<void>)
    | undefined;
  let raw: RawInit | undefined;
  let initResult: unknown;

  // ---- default services ----------------------------------------------------
  const config = createMemoryConfig();
  const rpcClient = createMockRpcClient(apis);
  const fakeAuth = createFakeAuth();
  const rpc: RpcService = {
    implement: implementContract,
    registerRouter: ({ router, contract, version }) => {
      assertRouterGuarded({ pluginId: metadata.pluginId, router });
      routers.push({ router, contract, version });
    },
    registerHttpHandler: () => {},
    registerWellKnownHandler: () => {},
  };
  const defaults = new Map<string, unknown>([
    [coreServices.logger.id, createMockLogger()],
    // The plugin sees the mock as the scoped database it declared a schema for.
    [coreServices.database.id, database as SafeDatabase<Record<string, unknown>>],
    [coreServices.rpc.id, rpc],
    [coreServices.rpcClient.id, rpcClient],
    [hostServices.rpcClientAs.id, async () => rpcClient],
    [hostServices.rpcClientAsUser.id, async () => rpcClient],
    // What the plugin itself registered stands in for the loaded plugin set.
    [coreServices.capabilities.id, { getAll: () => capabilities }],
    [
      hostServices.pluginIntrospection.id,
      {
        getAllAccessRules: () => accessRules,
        getAnonymousUsableAccessRuleIds: () => [],
        getResourceKinds: () => [],
        getRenamedPlugins: () => [],
      },
    ],
    [coreServices.config.id, config],
    [coreServices.settings.id, createSettingsService({ config })],
    [coreServices.queueManager.id, createMockQueueManager()],
    [coreServices.cacheManager.id, createFakeCacheManager()],
    [coreServices.eventBus.id, createMockEventBus()],
    [coreServices.signalService.id, createMockSignalService()],
    [coreServices.fetch.id, createMockFetch()],
    [coreServices.auth.id, fakeAuth.auth],
  ]);
  for (const provision of services) defaults.set(provision.ref.id, provision.impl);

  function resolveService<T>(ref: ServiceRef<T>): T {
    if (defaults.has(ref.id)) return defaults.get(ref.id) as T;
    const fallback = unprovidedService({ ref, mode: unprovidedServices }) as T;
    defaults.set(ref.id, fallback);
    return fallback;
  }

  // ---- extension points ----------------------------------------------------
  const stubs = new Map(extensionPoints.map((s) => [s.ref.id, s.handle]));
  // Ids this plugin contributed, so a repeated one fails as in the registry.
  const contributed = new Set<string>();
  function recordingHandle(ref: ExtensionPoint<unknown>): unknown {
    const stub = stubs.get(ref.id) as Record<string, unknown> | undefined;
    return new Proxy(
      {},
      {
        get(_target, method) {
          if (typeof method === "symbol" || method === "then") return;
          return (...args: unknown[]) => {
            checkContribution({
              point: ref,
              method,
              definition: args[0],
              plugin: metadata,
              firstParty,
              seen: contributed,
            });
            contributions.push({ extensionPoint: ref.id, method, args });
            const target = stub?.[method];
            return typeof target === "function" ? target(...args) : undefined;
          };
        },
      },
    );
  }

  // ---- the registration environment ----------------------------------------
  // The host's own environment: what it refuses, a test refuses too.
  const { register } = createPluginEnv({
    metadata: { ...metadata, firstParty },
    sink: {
    init: (args) => {
      raw = {
        deps: args.deps,
        clients: args.clients,
        schema: args.schema,
        contributes: args.contributes ?? [],
        init: args.init as unknown as AnyInit,
        afterPluginsReady: args.afterPluginsReady as unknown as RawInit["afterPluginsReady"],
      };
    },
    registerJob: (job) => {
      claims.job(job);
      jobs.push(job);
    },
    registerWorker: <T,>(definition: WorkerDefinition<T>): WorkerHandle<T> => {
      const names = claims.worker(definition);
      const captured: CapturedWorker = {
        definition: {
          id: definition.id,
          names: definition.names,
          retries: definition.retries,
        },
        worker: eraseWorker({ definition, queue: names.queue }),
        names,
        enqueued: [],
      };
      workers.push(captured);
      const queue = createMockQueueManager().getQueue<T>(captured.names.queue);
      return {
        queue,
        enqueue: async ({ data }) => {
          captured.enqueued.push(data);
          return `job-${captured.enqueued.length}`;
        },
      };
    },
    onUserDeleted: ({ handler }) => {
      userDeletedHandler = handler;
    },
    service: ({ ref, impl }) => {
      providedServices.push({ ref, impl });
    },
    serviceFactory: ({ ref, factory }) => {
      // The plugin under test is its own consumer in a unit test.
      providedServices.push({ ref, impl: factory({ consumer: metadata }) });
    },
    getService: async (ref) => resolveService(ref),
    extensionPoint: ({ ref, create }) => {
      ownedHandles.set(ref.id, { ref, create });
    },
    contributionHandle: (ref) => recordingHandle(ref),
    accessRules: (rules) => {
      accessRules.push(...rules);
    },
    resource: ({ resource, options }) => {
      const captured: CapturedResource = {
        resource: resource as unknown as ResourceDefinition<ResourceLevels>,
        options,
        runtime: undefined,
        linksChangedCount: 0,
        linkEdits: [],
      };
      resources.push(captured);
      accessRules.push(...Object.values(resource.rules));
      return {
        provide: (runtime) => {
          captured.runtime = runtime;
        },
        linksChanged: async () => {
          captured.linksChangedCount += 1;
        },
        beforeLinksChange: async (edit) => {
          captured.linkEdits.push(edit);
        },
        beforeLeave: async () => {},
        regrouped: async () => {},
      };
    },
    capabilities: (list) => {
      capabilities.push(...list);
    },
    settings: ({ definition, ...options }) => {
      settings.push({
        definition: definition as unknown as CapturedSettings["definition"],
        options,
      });
    },
    cleanup: (cleanup) => {
      cleanups.push(cleanup);
    },
    readinessCheck: (check) => {
      readinessChecks.push(check);
    },
    shutdownHook: (hook) => {
      shutdownHooks.push(hook);
    },
    },
  });

  // `register` may be async: the lifecycle methods below wait for it, and a
  // test that reads the captured registrations first awaits `registered`.
  // A synchronous failure (such as a second `registerInit`) throws right here.
  const registered = register(plugin);
  // A failure surfaces when the test awaits `registered` or runs a lifecycle
  // method; never as an unhandled rejection before that.
  registered.catch(() => {});

  // ---- lifecycle -----------------------------------------------------------
  function requireInit(): RawInit {
    if (!raw) {
      throw new Error(
        `${metadata.pluginId} never called registerInit from register.`,
      );
    }
    return raw;
  }

  function resolveInitDeps(): Record<string, unknown> {
    const declared = requireInit();
    const resolved: Record<string, unknown> = {};
    for (const [name, ref] of Object.entries(declared.deps)) {
      resolved[name] = resolveService(ref);
    }
    // Like the host: a plugin that declares a schema receives its scoped
    // database as `database`, without listing it in `deps`.
    if (declared.schema !== undefined) {
      resolved.database = resolveService(coreServices.database);
    }
    if (declared.clients) {
      const clients: Record<string, unknown> = {};
      for (const [name, entry] of Object.entries(declared.clients)) {
        const definition = clientDefinitionOf(entry);
        clients[name] =
          isOptionalClient(entry) && absent.has(definition.pluginId)
            ? undefined
            : rpcClient.forPlugin(definition);
      }
      resolved.clients = clients;
    }
    return resolved;
  }

  /** The contract check the host runs after `init`, before it serves anything. */
  function assertContract(contract: AnyContractRouter): void {
    assertNoContractIssues({
      pluginId: metadata.pluginId,
      issues: validatePluginContract({
        pluginId: metadata.pluginId,
        contract,
        // The host registers a contract's own rules with its router, and other
        // plugins' rules come from plugins a unit test does not load.
        registeredRuleIds: new Set(ruleIdsOf(contract)),
        registeredResourceTypes: new Set(
          resources.map(({ resource }) => resource.type),
        ),
      }),
    });
  }

  const initDeclaration = (): InitDeclaration | undefined =>
    raw && {
      deps: Object.keys(raw.deps),
      clients: Object.keys(raw.clients ?? {}),
      hasSchema: raw.schema !== undefined,
      contributes: raw.contributes.map((point) => point.id),
      hasAfterPluginsReady: raw.afterPluginsReady !== undefined,
    };

  const harness: TestPlugin = {
    metadata,
    get initDeclaration() {
      return initDeclaration();
    },
    routers,
    routerAt: <TRouter,>({ index = 0 }: { index?: number } = {}): TRouter => {
      const captured = routers[index];
      if (!captured) {
        throw new Error(
          `${metadata.pluginId} registered no router at index ${index}. Routers register in register() or init(); call init() first.`,
        );
      }
      return captured.router as TRouter;
    },
    jobs,
    workers,
    settings,
    accessRules,
    resources,
    capabilities,
    providedServices,
    contributions,
    get ownedExtensionPoints() {
      return [...ownedHandles.keys()];
    },
    cleanups,
    readinessChecks,
    registered,
    shutdownHooks,
    emittedHooks,
    services: { get: (ref) => resolveService(ref) },
    contributionsTo: (ref) =>
      contributions.filter((entry) => entry.extensionPoint === ref.id),
    extensionPointHandle: <T,>({
      ref,
      contributor = testPluginMetadata({ pluginId: "test-contributor" }),
    }: {
      ref: ExtensionPoint<T>;
      contributor?: PluginMetadata;
    }): T => {
      const owned = ownedHandles.get(ref.id);
      if (!owned) {
        throw new Error(
          `${metadata.pluginId} did not register the extension point ${ref.id}.`,
        );
      }
      return contributionHandle({
        point: ref,
        handle: owned.create({ plugin: contributor }) as T,
        plugin: contributor,
      });
    },
    init: async () => {
      await registered;
      const declared = requireInit();
      initResult = await declared.init(resolveInitDeps());
      for (const { contract } of routers) assertContract(contract);
      return initResult;
    },
    afterPluginsReady: async () => {
      await registered;
      const declared = requireInit();
      if (!declared.afterPluginsReady) return;
      await declared.afterPluginsReady({
        ...resolveInitDeps(),
        initResult,
        onHook: ({
          hook,
          listener,
          options,
        }: {
          hook: Hook<never>;
          listener: (payload: never) => Promise<void>;
          options: HookSubscribeOptions;
        }) => {
          if (options.mode === "work-queue") {
            if (workerGroups.has(options.workerGroup)) {
              throw pluginError({
                code: "CSP507",
                message: `Duplicate workerGroup '${options.workerGroup}' detected in plugin ${metadata.pluginId} for hook ${hook.id}. Each workerGroup must be unique within a plugin.`,
              });
            }
            workerGroups.add(options.workerGroup);
          }
          const list = hookListeners.get(hook.id) ?? [];
          list.push(listener);
          hookListeners.set(hook.id, list);
          return noop;
        },
        emitHook: async ({
          hook,
          payload,
        }: {
          hook: Hook<unknown>;
          payload: unknown;
        }) => {
          assertHookEmittable({
            plugin: { ...metadata, firstParty },
            hookId: hook.id,
          });
          emittedHooks.push({
            hook: hook.id,
            payload: parsePayload({ hook, payload }),
          });
        },
      });
    },
    boot: async () => {
      await harness.init();
      await harness.afterPluginsReady();
    },
    fireHook: async ({ hook, payload }) => {
      const delivered = parsePayload({ hook: hook as Hook<unknown>, payload });
      for (const listener of hookListeners.get(hook.id) ?? []) {
        await (listener as (payload: unknown) => Promise<void>)(delivered);
      }
    },
    runJob: async ({ id }) => {
      const job = jobs.find((candidate) => candidate.id === id);
      if (!job) throw new Error(`${metadata.pluginId} registered no job ${id}.`);
      await job.run({ logger: resolveService(coreServices.logger) });
    },
    runWorker: async ({ id, data, dueAt = new Date() }) => {
      const worker = workers.find((candidate) => candidate.definition.id === id);
      if (!worker) {
        throw new Error(`${metadata.pluginId} registered no worker ${id}.`);
      }
      // The same parse-then-handle the host runs: data the worker's payload
      // schema rejects throws an UnrecoverableJobError here too.
      return await worker.worker.run({
        job: {
          id: `job-${worker.enqueued.length}`,
          data,
          timestamp: dueAt,
          dueAt,
          attempts: 0,
        },
        logger: resolveService(coreServices.logger),
      });
    },
    deleteUser: async ({ userId, tx }) => {
      if (!userDeletedHandler) {
        throw new Error(`${metadata.pluginId} registered no onUserDeleted handler.`);
      }
      await userDeletedHandler({
        userId,
        tx:
          tx ??
          (resolveService(coreServices.database) as unknown as UserDeletedContext["tx"]),
      });
    },
    cleanup: async () => {
      for (const cleanup of cleanups.toReversed()) {
        await cleanup.run({ reason: "uninstall" });
      }
    },
  };
  return harness;
}
