import type { ExtensionPoint, ServiceRef } from "@checkstack/backend-api";
import type { PluginMetadata } from "@checkstack/common";

/** Erased callback type used in PendingInit storage */
export type InitCallback = (deps: Record<string, unknown>) => Promise<unknown>;

export interface PendingInit {
  metadata: PluginMetadata;
  pluginPath: string;
  deps: Record<string, ServiceRef<unknown>>;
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
