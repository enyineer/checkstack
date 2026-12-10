import type {
  ClientsSpec,
  ExtensionPoint,
  ServiceRef,
} from "@checkstack/backend-api";
import type { UserDeletedHandler } from "./plugin-user-deleted";
import type { PluginMetadata } from "@checkstack/common";

/** Erased callback type used in PendingInit storage */
export type InitCallback = (deps: Record<string, unknown>) => Promise<unknown>;

export interface PendingInit {
  metadata: PluginMetadata;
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
