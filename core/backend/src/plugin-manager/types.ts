import type {
  AfterPluginsReadyContext,
  BackendPlugin,
  ClientsSpec,
  ExtensionPoint,
  InitResultContext,
  ServiceRef,
} from "@checkstack/backend-api";
import type { UserDeletedHandler } from "./plugin-user-deleted";
import type { PluginMetadata } from "@checkstack/common";

/** Erased callback type used in PendingInit storage */
export type InitCallback = (deps: Record<string, unknown>) => Promise<unknown>;

/**
 * Erase a plugin's typed `init` / `afterPluginsReady` into {@link InitCallback}s:
 * the single registry boundary both plugin loaders store callbacks through.
 *
 * The loader builds the dependency object at runtime from the SAME `deps` /
 * `clients` / `schema` declaration the plugin passed to `registerInit` (one
 * value per declared key, resolved from its service ref), so the object it
 * hands back has the shape the callback's parameter type was derived from.
 * That correspondence holds by construction of the loader, not by the type
 * system: a per-key resolution over a mapped type still needs one assertion,
 * and this is where it lives. Every other call site stays typed.
 */
export function eraseInit<TDeps, R>({
  init,
  afterPluginsReady,
}: {
  init: (deps: TDeps) => Promise<R>;
  afterPluginsReady?: (
    deps: TDeps & AfterPluginsReadyContext & InitResultContext<R>,
  ) => Promise<void>;
}): { init: InitCallback; afterPluginsReady?: InitCallback } {
  return {
    init: (deps) => init(deps as TDeps),
    afterPluginsReady: afterPluginsReady
      ? (deps) =>
          afterPluginsReady(
            deps as TDeps & AfterPluginsReadyContext & InitResultContext<R>,
          )
      : undefined,
  };
}

export interface PendingInit {
  metadata: PluginMetadata;
  /** npm package name; absent for a plugin handed over in a test. */
  packageName?: string;
  /** The module's plugin, to register it again after a failed upgrade. */
  backendPlugin?: BackendPlugin;
  /** Installed into this instance, rather than shipped with the platform. */
  runtimeInstalled?: boolean;
  pluginPath: string;
  deps: Record<string, ServiceRef<unknown>>;
  /** The typed cross-plugin clients (`registerInit({ clients })`). */
  clients?: ClientsSpec;
  /** Starts the plugin's registered jobs and workers once every plugin is up. */
  jobs?: { activate: () => Promise<void> };
  /** The plugin's `env.onUserDeleted` subscriptions, set up with its hooks. */
  userDeletedHandlers?: UserDeletedHandler[];
  /** Extension points the plugin declared it contributes to (init ordering). */
  contributes?: ExtensionPoint<unknown>[];
  init: InitCallback;
  afterPluginsReady?: InitCallback;
  schema?: Record<string, unknown>;
  /**
   * What `init` returned. Set by the loader once `init` resolves and handed
   * to `afterPluginsReady` as `initResult`.
   */
  initResult?: unknown;
}
