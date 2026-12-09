import { NodePgDatabase } from "drizzle-orm/node-postgres";
import { ServiceRef } from "./service-ref";
import { ExtensionPoint } from "./extension-point";
import type { AccessRule, PluginMetadata } from "@checkstack/common";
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

export type BackendPluginRegistry = {
  registerInit: <
    D extends Deps,
    S extends Record<string, unknown> | undefined = undefined,
  >(args: {
    deps: D;
    schema?: S;
    /**
     * Phase 2: Initialize the plugin.
     * Use this to register routers, services, and set up internal state.
     * DO NOT make RPC calls to other plugins here - use afterPluginsReady instead.
     */
    init: (deps: ResolvedDeps<D> & DatabaseDeps<S>) => Promise<void>;
    /**
     * Phase 3: Called after ALL plugins have initialized.
     * Safe to make RPC calls to other plugins and subscribe to hooks.
     * Receives the same deps as init, plus onHook and emitHook.
     */
    afterPluginsReady?: (
      deps: ResolvedDeps<D> & DatabaseDeps<S> & AfterPluginsReadyContext,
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
  registerExtensionPoint: <T>(ref: ExtensionPoint<T>, impl: T) => void;
  getExtensionPoint: <T>(ref: ExtensionPoint<T>) => T;
  /**
   * Register access rules for this plugin.
   */
  registerAccessRules: (accessRules: AccessRule[]) => void;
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
   * Declare notification subscription specs this plugin owns. Called
   * synchronously during `register()` so the plugin loader can derive
   * init-order dependencies from each spec's target: an emitter
   * targeting `catalogSystemTarget` automatically waits for catalog's
   * init + afterPluginsReady before its own. Plugins still call the
   * notification-backend RPC `registerSubscriptionSpec` from
   * afterPluginsReady — this declaration is purely for ordering.
   *
   * Each entry must carry an `ownerPlugin` that matches the calling
   * plugin id, and a `target.ownerPlugin` describing the plugin that
   * owns the target type the spec is bound to.
   */
  registerSubscriptionSpecs: (
    specs: ReadonlyArray<{
      readonly ownerPlugin: string;
      readonly target: { readonly ownerPlugin: string };
    }>,
  ) => void;
  pluginManager: {
    getAllAccessRules: () => { id: string; description?: string }[];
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
