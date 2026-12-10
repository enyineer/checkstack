import { NodePgDatabase } from "drizzle-orm/node-postgres";
import { ServiceRef } from "./service-ref";
import type { ExtensionPoint, ExtensionPointFactory } from "./extension-point";
import type { z } from "zod";
import type { RegisterSettingsOptions } from "./settings-router";
import type {
  SettingsDefinition,
  AccessRule,
  CapabilityDefinition,
  InheritanceKind,
  PluginMetadata,
  ResourceDefinition,
  ResourceLevels,
} from "@checkstack/common";
import type { ResourceResolver } from "./resource-resolver";
import type { ResourceInheritanceEdge } from "./resource-inheritance";
import type {
  Hook,
  HookEventMeta,
  HookSubscribeOptions,
  HookUnsubscribe,
} from "./hooks";
import { Router } from "@orpc/server";
import { RpcContext, type RegisterRouterOptions } from "./rpc";
import { AnyContractRouter } from "@orpc/contract";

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

export type PluginContext = {
  pluginId: string;
};

/**
 * Context available during the afterPluginsReady phase.
 * Contains hook operations that are only safe after all plugins are initialized.
 */
export type AfterPluginsReadyContext = {
  /**
   * Subscribe to a hook. Only available in afterPluginsReady phase.
   * @returns Unsubscribe function
   */
  onHook: <T>(
    hook: Hook<T>,
    listener: (payload: T, meta?: HookEventMeta) => Promise<void>,
    options?: HookSubscribeOptions,
  ) => HookUnsubscribe;
  /**
   * Emit a hook event. Only available in afterPluginsReady phase.
   */
  emitHook: <T>(hook: Hook<T>, payload: T) => Promise<void>;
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
    /** The parent type, e.g. `catalogSystem.type`. */
    parent: string;
    kind: InheritanceKind;
  };
}

/** The runtime half of a resource: what only exists once `init` has run. */
export interface ResourceRuntime {
  /**
   * Resolve ids to names and search, for the Teams grant picker and grant
   * lists. The read rule id is derived from the resource.
   */
  resolver?: Omit<ResourceResolver, "readAccessRuleId">;
  /**
   * The batch lookups over the plugin's own link table. Required when the
   * resource was registered with `inherits`.
   */
  links?: Pick<ResourceInheritanceEdge, "parentsOf" | "childrenOf">;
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

export type BackendPluginRegistry = {
  /**
   * Declare the plugin's init: its service dependencies, its database schema and
   * the two lifecycle callbacks. Call it exactly once from `register`; the host
   * reads `deps` BEFORE any `init` runs to order plugins (dependencies first).
   */
  registerInit: <
    D extends Deps,
    S extends Record<string, unknown> | undefined = undefined,
    R = void,
  >(args: {
    deps: D;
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
     * the plugin's dependencies have initialized. Calls on an extension point
     * whose owner has not registered it yet are buffered and replayed when it
     * does, so contributing never depends on init order.
     *
     * Return whatever `afterPluginsReady` needs; it arrives typed as
     * `initResult`.
     *
     * DO NOT make RPC calls to other plugins here - use afterPluginsReady instead.
     */
    init: (deps: ResolvedDeps<D> & DatabaseDeps<S>) => Promise<R>;
    /**
     * Called after ALL plugins have initialized.
     * Safe to make RPC calls to other plugins and subscribe to hooks.
     * Receives the same deps as init, plus onHook, emitHook and `initResult`.
     */
    afterPluginsReady?: (
      deps: ResolvedDeps<D> &
        DatabaseDeps<S> &
        AfterPluginsReadyContext &
        InitResultContext<R>,
    ) => Promise<void>;
  }) => void;
  registerService: <S>(ref: ServiceRef<S>, impl: S) => void;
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
   * contributor passing anything. Register it from `register` (the handle then
   * exists before any `init`, so methods that return a value work) or from
   * `init` (contributions made earlier are buffered and replayed).
   */
  registerExtensionPoint: <T>(
    ref: ExtensionPoint<T>,
    create: ExtensionPointFactory<T>,
  ) => void;
  /**
   * The handle of an extension point, bound to THIS plugin. Call it from
   * `init` / `afterPluginsReady` (never from `register`). A contribution made
   * before the owner registered the extension point is buffered and replayed
   * once it does.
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
    resource: ResourceDefinition<Levels>,
    options?: RegisterResourceOptions,
  ) => ResourceRegistration;
  /**
   * Register the capabilities this plugin owns (built with
   * `defineCapabilities` in its `*-common` package). Every capability's
   * `pluginId` must equal this plugin's id. All loaded capabilities end up in
   * one registry, readable through `pluginManager.getAllCapabilities()`.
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
    definition: SettingsDefinition<T, TGet, TUpdate>,
    options?: RegisterSettingsOptions<T>,
  ) => void;
  /**
   * Registers an oRPC router and its contract for this plugin.
   * The contract is used for OpenAPI generation.
   */
  registerRouter: <C extends AnyContractRouter>(
    router: Router<C, RpcContext>,
    contract: C,
    options?: RegisterRouterOptions,
  ) => void;
  /**
   * Register cleanup logic to be called when the plugin is deregistered.
   * Multiple cleanup handlers can be registered; they run in LIFO order.
   */
  registerCleanup: (cleanup: () => Promise<void>) => void;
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
  pluginManager: {
    getAllAccessRules: () => { id: string; description?: string }[];
    /**
     * Every capability registered by the loaded plugins (the one registry the
     * auth plugin reads to build roles and presets).
     */
    getAllCapabilities: () => CapabilityDefinition[];
    /**
     * Qualified ids of access rules an anonymous caller can actually use (rules
     * required by at least one `public` procedure). Used to guard the role
     * editor against granting inert permissions to the anonymous role.
     */
    getAnonymousUsableAccessRuleIds: () => string[];
    /**
     * Team-scopable resource kinds derived from the registered contracts (any
     * procedure whose access rule carries `instanceAccess`). `createCapable` is
     * true when a team can be granted the authority to create that type. Used
     * by the teams admin UI.
     */
    getResourceKinds: () => {
      resourceType: string;
      label: string;
      /** Plural of `label` ("Health checks"). */
      labelPlural: string;
      pluginId: string;
      createCapable: boolean;
    }[];
  };
};

export type BackendPlugin = {
  /**
   * Plugin metadata containing the pluginId.
   * This should be imported from the plugin's common package.
   */
  metadata: PluginMetadata;
  register: (env: BackendPluginRegistry) => void;
};

export function createBackendPlugin(config: BackendPlugin): BackendPlugin {
  return config;
}
