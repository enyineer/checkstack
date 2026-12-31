import { NodePgDatabase } from "drizzle-orm/node-postgres";
import { ServiceRef } from "./service-ref";
import type { HookListener, OutboxExecutor } from "./event-bus-types";
import type { ExtensionPoint, ExtensionPointFactory } from "./extension-point";
import type { z } from "zod";
import type { RegisterSettingsOptions } from "./settings-router";
import type {
  SettingsDefinition,
  AccessRule,
  CapabilityDefinition,
  InheritanceKind,
  PluginIdentity,
  PluginMetadata,
  ResourceDefinition,
  ResourceType,
  ResourceLevels,
  Text,
  Hook,
} from "@checkstack/common";
import type { ResourceResolver } from "./resource-resolver";
import type {
  ParentContainer,
  ResourceInheritanceEdge,
} from "./resource-inheritance";
import type { HookSubscribeOptions, HookUnsubscribe } from "./hooks";
import type { ClientsSpec, ResolvedClients } from "./clients";
import type { JobDefinition, WorkerDefinition, WorkerHandle } from "./jobs";
import type { ScopedTransaction } from "./scoped-transaction";

export type Deps = Record<string, ServiceRef<unknown>>;

// Helper to extract the T from ServiceRef<T>
export type ResolvedDeps<T extends Deps> = {
  [K in keyof T]: T[K]["T"];
};

/**
 * Safe database type that omits Drizzle's relational query API.
 * The relational query API bypasses schema isolation and is blocked
 * at runtime by the scoped database proxy. This type prevents
 * accidental usage at compile-time.
 */
export type SafeDatabase<S extends Record<string, unknown>> = Omit<
  NodePgDatabase<S>,
  "query"
>;

/**
 * Helper type for database dependency injection.
 * If schema S is provided, adds typed database; otherwise adds nothing.
 * Uses SafeDatabase to prevent relational query API usage.
 */
export type DatabaseDeps<S extends Record<string, unknown> | undefined> =
  S extends undefined ? unknown : { database: SafeDatabase<NonNullable<S>> };

/**
 * Context available during the afterPluginsReady phase.
 * Contains hook operations that are only safe after all plugins are initialized.
 */
export type AfterPluginsReadyContext = {
  /**
   * Subscribe to a hook. Only available in afterPluginsReady phase.
   * `options.mode` decides which instances run the listener, see
   * {@link HookSubscribeOptions}. A subscription that fails (two with the same
   * `workerGroup`) fails the boot.
   * @returns Unsubscribe function
   */
  onHook: <T>(args: {
    hook: Hook<T>;
    listener: HookListener<T>;
    options: HookSubscribeOptions;
  }) => HookUnsubscribe;
  /**
   * Emit a hook event. Only available in afterPluginsReady phase.
   */
  emitHook: <T>(args: {
    hook: Hook<T>;
    payload: T;
    tx?: OutboxExecutor;
    occurredAt?: Date;
  }) => Promise<void>;
};

/**
 * Context handed to a shutdown hook when the backend process is draining
 * (SIGTERM / SIGINT).
 */
export type ShutdownContext = {
  /**
   * Aborts when this hook's own time budget runs out. Pass it to `fetch`,
   * queries or any awaitable you can cancel so the hook stops promptly; the
   * orchestrator stops waiting for the hook at that point regardless.
   */
  signal: AbortSignal;
  /** Absolute wall-clock time (epoch ms) at which this hook is abandoned. */
  deadline: number;
};

/**
 * A plugin shutdown hook. Registered with `env.registerShutdownHook`.
 */
export type ShutdownHook = {
  /** Short name used in shutdown logs. */
  name: string;
  /** Flush buffers, stop timers, release resources. Must be idempotent. */
  run: (context: ShutdownContext) => Promise<void>;
  /** Per-hook time budget in ms. Defaults to the platform default (10s). */
  timeoutMs?: number;
  /**
   * When the hook runs.
   * - `"flush"` (default): after in-flight HTTP requests have drained. Flush
   *   buffers, stop timers and pollers, release resources.
   * - `"quiesce"`: right after the server stops listening and BEFORE the
   *   request drain. Use it to stop taking new work (close intake listeners) or
   *   to end long-lived responses (SSE streams) so the drain is not held up by
   *   them. Keep it fast; do not flush buffers here.
   */
  phase?: "quiesce" | "flush";
};

/** What `env.registerResource` takes besides the definition. */
export interface RegisterResourceOptions {
  /**
   * The resource attaches to a parent (a system): team access follows the
   * parent's links. Supply the two link lookups later with
   * {@link ResourceRegistration.provide} (they need the database).
   */
  inherits?: {
    /**
     * The parent resource: its definition (`catalogSystemResource`), or, for a
     * platform package that must not import the owning domain's `*-common`, a
     * `foreignResourceType({ qualified })`. Never a bare string.
     */
    parent: ResourceDefinition | ResourceType;
    kind: InheritanceKind;
  };
}

/** The runtime half of a resource: what only exists once `init` has run. */
export interface ResourceRuntime {
  /**
   * Resolve ids to names and search, for the Teams grant picker and grant
   * lists. The read rule id is derived from the resource.
   */
  resolver?: Omit<ResourceResolver, "readAccess">;
  /**
   * The batch lookups over the plugin's own link table. Required when the
   * resource was registered with `inherits`.
   */
  links?: Pick<
    ResourceInheritanceEdge,
    "parentsOf" | "childrenOf" | "viaContainers"
  >;
}

/** Handle returned by `env.registerResource`; use it from `init`. */
export interface ResourceRegistration {
  /**
   * Publish the resolver and the inheritance link lookups. Call it once from
   * `init`, after the service that reads the plugin's tables exists. Ending
   * `init` without supplying `links` for a resource registered with `inherits`
   * fails the plugin's boot.
   */
  provide: (runtime: ResourceRuntime) => void;
  /**
   * Call after every committed change to the parent links of this resource
   * (created with links, links edited, deleted). See
   * `ResourceInheritanceRegistry.linksChanged`.
   */
  linksChanged: () => Promise<void>;
  /**
   * Call BEFORE an edit that removes parent links of one of these objects, with
   * every parent it will have afterwards. Keeps an object private that was
   * private only through its parents. When it throws, do not write the edit. See
   * `ResourceInheritanceRegistry.beforeLinksChange`.
   */
  beforeLinksChange: (args: {
    id: string;
    parentIds: readonly string[];
  }) => Promise<void>;
  /**
   * For a resource others inherit from: call BEFORE some of its objects leave a
   * container (a system leaves a group). When it throws, do not write the edit.
   * See `ResourceInheritanceRegistry.beforeParentsLeave`.
   */
  beforeLeave: (args: {
    container: ParentContainer;
    ids: string[];
  }) => Promise<void>;
  /**
   * For a resource others inherit from: call after every committed change to
   * what a container of it holds. See
   * `ResourceInheritanceRegistry.parentsRegrouped`.
   */
  regrouped: () => Promise<void>;
}

/**
 * What `afterPluginsReady` receives from `init`: the value `init` returned,
 * typed. Build services once in `init`, return what the later phase needs, and
 * destructure it here; there is no module-level holder to assign and no getter
 * that throws "not initialized".
 */
export type InitResultContext<R> = {
  /** The value `init` returned (`void` when it returned nothing). */
  initResult: R;
};

/**
 * The typed cross-plugin clients of a plugin, handed to `init` and
 * `afterPluginsReady` next to the service deps.
 */
export type ClientsContext<C extends ClientsSpec> = {
  /**
   * One typed RPC client per entry of `registerInit({ clients })`. An entry
   * wrapped in `optional(...)` is `undefined` when that plugin is not installed.
   */
  clients: ResolvedClients<C>;
};

/** What the handler of `env.onUserDeleted` receives. */
export type UserDeletedContext = {
  /** The id of the deleted user. */
  userId: string;
  /**
   * A transaction on THIS plugin's own database schema. The cleanup commits or
   * rolls back as one, and a failure is retried by the queue.
   */
  tx: ScopedTransaction<Record<string, unknown>>;
};

/** Why a cleanup handler runs. */
export type CleanupReason = "uninstall" | "upgrade" | "shutdown";

/** What a cleanup handler receives. */
export type CleanupContext = {
  /**
   * Why the handler runs: `"uninstall"` when the plugin is removed at runtime,
   * `"upgrade"` when another version of the plugin is about to take over in
   * this process (its data stays, so release resources but delete nothing),
   * `"shutdown"` when the process drains (after the plugin's shutdown hooks).
   */
  reason: CleanupReason;
};

/** A handler registered with `env.registerCleanup`. */
export type CleanupHandler = {
  /** Short name used in the log when the handler fails. */
  name: string;
  /** Release what the plugin holds. Must be idempotent. */
  run: (context: CleanupContext) => Promise<void> | void;
};

/** A readiness probe registered with `env.registerReadinessCheck`. */
export type PluginReadinessCheck = {
  /**
   * Probe id, unique within the plugin (`"pool-connected"`). Operator-facing
   * and stable: `/.checkstack/ready` lists the probe as `<pluginId>.<name>`.
   */
  name: string;
  /** Sentence-case description of what the probe checks, shown next to it. */
  label: Text;
  /** True if the instance must not take traffic until this probe is ok. */
  critical?: boolean;
  /**
   * Return quickly (under 1s); cache a slow probe's last result and refresh in
   * the background, as `/.checkstack/ready` is polled on a tight loop.
   */
  check: (context: {
    /** Aborts when the probe exceeds its time budget. */
    signal: AbortSignal;
  }) => Promise<{ ok: boolean; message?: string }>;
};

export type BackendPluginRegistry = {
  /**
   * Declare the plugin's init: its service dependencies, its typed clients of
   * other plugins, its database schema and the two lifecycle callbacks. Call it
   * exactly once from `register`; the host reads `deps` and `clients` BEFORE
   * any `init` runs to order plugins (the plugins you use first).
   */
  registerInit: <
    D extends Deps,
    S extends Record<string, unknown> | undefined = undefined,
    R = void,
    C extends ClientsSpec = Record<never, never>,
  >(args: {
    deps: D;
    /**
     * The other plugins this plugin calls over RPC, by the name you want to
     * use for them: `{ catalog: CatalogApi, notifications: optional(NotificationApi) }`.
     * Each entry makes the host initialize that plugin first, gives you a typed
     * client in `init` and `afterPluginsReady`, and, when wrapped in
     * `optional(...)`, tolerates the plugin being absent (the client is then
     * `undefined`). A required plugin that is not installed fails the boot with
     * a message naming both plugins. Two plugins that call each other are fine:
     * an ordering edge that would close a cycle is dropped, because the client
     * is only used at call time.
     */
    clients?: C;
    schema?: S;
    /**
     * Extension points this plugin's `init` contributes to, for the ones that
     * need ordering (an extension point created with `initBeforeConsumersOf`,
     * such as the queue and cache backends): the host initializes this plugin
     * before every plugin that depends on the services that point names.
     * Omit it for every other extension point.
     */
    contributes?: ExtensionPoint<unknown>[];
    /**
     * The one place a plugin builds things: create services, register
     * routers, contribute to extension points
     * (`env.getExtensionPoint(x).registerY(def)`), start workers. Runs after
     * the plugin's dependencies have initialized. Every extension point is
     * offered before the first `init`, so contributing never depends on init
     * order.
     *
     * Return whatever `afterPluginsReady` needs; it arrives typed as
     * `initResult`.
     *
     * DO NOT make RPC calls to other plugins here - use afterPluginsReady instead.
     */
    init: (
      deps: ResolvedDeps<D> & DatabaseDeps<S> & ClientsContext<C>,
    ) => Promise<R>;
    /**
     * Called after ALL plugins have initialized.
     * Safe to make RPC calls to other plugins and subscribe to hooks.
     * Receives the same deps as init, plus onHook, emitHook and `initResult`.
     */
    afterPluginsReady?: (
      deps: ResolvedDeps<D> &
        DatabaseDeps<S> &
        ClientsContext<C> &
        AfterPluginsReadyContext &
        InitResultContext<R>,
    ) => Promise<void>;
  }) => void;
  /**
   * Run a job on a schedule, ONCE per tick across all pods. The framework
   * derives the queue, consumer group and recurring-job key from your plugin id
   * and the job `id` (pin them with `names` when the job predates the
   * convention), schedules it under a stable key so N pods keep exactly one
   * schedule, catches and logs failures, and cancels schedules of this plugin
   * that no job claims anymore. Call it from `init` or `register`; the job is
   * activated once every plugin has initialized.
   */
  registerJob: (job: JobDefinition) => void;
  /**
   * Process jobs that code enqueues, once per job across all pods. Returns a
   * typed `enqueue`. Names follow the same convention as {@link registerJob}.
   * Failures are logged and rethrown so the queue retries them.
   */
  registerWorker: <T>(worker: WorkerDefinition<T>) => WorkerHandle<T>;
  /**
   * Clean up after a deleted user. The handler runs once per cluster in a
   * transaction on this plugin's own schema (`tx`), and is retried on failure.
   * Replaces a hand-written subscription to the user-deleted hook.
   *
   * `workerGroup` defaults to `user-cleanup`; only pass it to keep the name of
   * a subscription that predates the default.
   */
  onUserDeleted: (args: {
    handler: (context: UserDeletedContext) => Promise<void>;
    /**
     * The queue consumer group. Defaults to `user-cleanup`; only pass it to
     * keep the name of a subscription that predates the default.
     */
    workerGroup?: string;
  }) => void;
  /** Provide a service other plugins can depend on through `ref`. */
  registerService: <S>(args: { ref: ServiceRef<S>; impl: S }) => void;
  /**
   * Provide a service that is BOUND to each consuming plugin: `factory` runs
   * once per consumer (with that plugin's metadata) and the consumer gets its
   * own instance. Use it when the service must know WHO calls it (attribute or
   * qualify what the caller registers, clean up when that plugin is removed),
   * the way `coreServices.logger` and `coreServices.eventBus` are bound.
   * Consumers depend on it exactly like a service from `registerService`.
   */
  registerServiceFactory: <S>(args: {
    ref: ServiceRef<S>;
    factory: (args: { consumer: PluginIdentity }) => S | Promise<S>;
  }) => void;
  /**
   * Resolve a platform service registered by another plugin under `ref`,
   * using THIS plugin's identity as the consumer (for audit / scoped
   * factories). Mirrors the standard dependency-injection resolution used
   * for declared `deps`, but allows resolving ARBITRARY cross-plugin refs
   * at runtime — the path used by the automation dispatch engine to hand
   * `getService` to provider actions at execute time.
   *
   * Resolves the service, or throws a clear error if `ref` is not
   * registered (it never silently returns `undefined`). Safe to call from
   * `init` / `afterPluginsReady` onward, by which point services are
   * registered.
   */
  getService: <S>(ref: ServiceRef<S>) => Promise<S>;
  /**
   * Offer an extension point other plugins contribute to. `create` builds the
   * handle for ONE contributing plugin and receives that plugin's metadata, so
   * the owner can qualify ids and attribute the contribution without the
   * contributor passing anything. Call it from `register` only: the handle then
   * exists before any `init`, so a method that returns a value returns it.
   */
  registerExtensionPoint: <T>(args: {
    ref: ExtensionPoint<T>;
    create: ExtensionPointFactory<T>;
  }) => void;
  /**
   * The handle of an extension point, bound to THIS plugin. Call it from
   * `init` / `afterPluginsReady` (never from `register`). When no installed
   * plugin offers the point, the host logs a warning naming both sides and
   * keeps the contribution until a plugin that offers it is installed.
   */
  getExtensionPoint: <T>(ref: ExtensionPoint<T>) => T;
  /**
   * Register access rules for this plugin.
   */
  registerAccessRules: (accessRules: AccessRule[]) => void;
  /**
   * Register a team-scopable resource (built with `defineResource` in the
   * plugin's `*-common`): its access rules, its team-access inheritance and,
   * from `init`, its name resolver, all keyed by the resource's own type.
   * Rules no capability of this plugin claims get derived default capabilities
   * (view / operate / edit), so a new plugin's rules are reachable out of the
   * box. Declare your own `registerCapabilities` for finer titles, `requires`
   * across plugins, or `admin`-level rules; those win.
   */
  registerResource: <Levels extends ResourceLevels>(
    args: { resource: ResourceDefinition<Levels> } & RegisterResourceOptions,
  ) => ResourceRegistration;
  /**
   * Register the capabilities this plugin owns (built with
   * `defineCapabilities` in its `*-common` package). Every capability's
   * `pluginId` must equal this plugin's id. All loaded capabilities end up in
   * one registry, readable through `hostServices.pluginIntrospection`.
   */
  registerCapabilities: (capabilities: readonly CapabilityDefinition[]) => void;
  /**
   * Implement the get / update procedures of a `defineSettings` definition
   * (built in the plugin's `*-common`): reads are redacted, an update validates
   * the whole value, stores it (secrets encrypted) and calls `onChange`. The
   * plugin's own router omits these procedures; read the value in handlers
   * with `coreServices.settings` (`settings.get(def)`). Call it from
   * `register`; for a definition without `access` it only records the store.
   */
  registerSettings: <
    T extends z.ZodObject,
    TGet extends string,
    TUpdate extends string,
  >(
    args: {
      definition: SettingsDefinition<T, TGet, TUpdate>;
    } & RegisterSettingsOptions<T>,
  ) => void;
  /**
   * Register cleanup logic to be called when the plugin is deregistered
   * (uninstalled) and when the process shuts down. Multiple cleanup handlers
   * can be registered; they run in LIFO order, each at most once. A throwing handler is logged under its
   * `name` and never stops the others.
   */
  registerCleanup: (cleanup: CleanupHandler) => void;
  /**
   * Contribute a readiness probe to the platform's `/.checkstack/ready` endpoint. The
   * platform namespaces it as `<pluginId>.<name>`, passes an abort `signal`
   * that fires when the probe exceeds its budget, and removes it when the
   * plugin is uninstalled. Use it for preconditions that must hold before the
   * instance takes traffic (a connection pool is up, a migration finished).
   */
  registerReadinessCheck: (check: PluginReadinessCheck) => void;
  /**
   * Register logic to run when the backend process shuts down gracefully
   * (SIGTERM / SIGINT, e.g. a rolling deploy).
   *
   * Hooks run in REVERSE dependency order: a plugin's hooks run before those of
   * the plugins it depends on, so a hook can still use its dependencies' services.
   * Within one plugin they run in reverse registration order (LIFO). Each hook
   * has its own timeout (default 10s); a hook that throws or times out is
   * logged and never blocks the others. Each hook runs at most once.
   *
   * By the time hooks run, the server has stopped accepting new connections
   * and in-flight HTTP requests have drained. Queue workers, the database
   * pools and the cache are closed AFTER all hooks, so they are still usable.
   * Handlers registered with `registerCleanup` run after the plugin's shutdown
   * hooks, so a shutdown implies a deregistration of everything.
   *
   * Use this (not `registerCleanup`) for flushing buffered state; keep the
   * hook fast and idempotent.
   */
  registerShutdownHook: (hook: ShutdownHook) => void;
};

export type BackendPlugin = {
  /**
   * Plugin metadata containing the pluginId.
   * This should be imported from the plugin's common package.
   */
  metadata: PluginMetadata;
  /**
   * Declare the plugin: its init, services, extension points, access rules and
   * routers. May be async (the loader awaits it before sorting plugins), so a
   * plugin can load a lazily imported schema or read a file before declaring.
   * Never contribute to another plugin's extension point from here: that is
   * `init`'s job (see `registerInit`).
   */
  register: (env: BackendPluginRegistry) => void | Promise<void>;
};

export function createBackendPlugin(config: BackendPlugin): BackendPlugin {
  return config;
}
