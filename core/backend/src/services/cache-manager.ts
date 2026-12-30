import { type Logger } from "@checkstack/common";
import { pluginError } from "@checkstack/common/host";
import { createSettingsService } from "@checkstack/backend-api/host";
import type {
  CacheActiveState,
  CacheManager,
  CachePlugin,
  CacheProvider,
  CacheStats,
  ListEntriesOptions,
  ListEntriesResult,
} from "@checkstack/cache-api";
import type { CachePluginRegistryImpl } from "./cache-plugin-registry";
import {
  type ConfigService,
  readConfigView,
  type ConfigView,
  type SettingsService,
  type AdvisoryLockService,
} from "@checkstack/backend-api";
import { z } from "zod";
import { validateSubmittedConfig } from "./kept-secrets";
import {
  defineSettings,
  extractErrorMessage,
  runConnectionTest,
  type ConnectionTestResult,
} from "@checkstack/common";

/**
 * The active cache plugin pointer, with a version for multi-instance
 * coordination. An INTERNAL settings store: a row that was never saved means
 * "no backend chosen yet" (the registry's declared default backend), so it is
 * read with `find`. The id is the PERSISTED config id.
 */
const activeCachePointerSettings = defineSettings({
  id: "cache:active",
  version: 1,
  schema: z.object({
    activePluginId: z.string(),
    version: z.number(),
  }),
  default: { activePluginId: "", version: 0 },
});

/**
 * A no-op CacheProvider used while no backend serves (before configuration is
 * loaded, or when the active backend's plugin is not installed). All
 * operations are safe to call but behave as if the cache is empty; a cache may
 * always be empty, so callers stay correct. The manager reports the reason
 * through `getActiveState()` and logs it as an error.
 */
const nullProvider: CacheProvider = {
  // eslint-disable-next-line unicorn/no-useless-undefined
  get: async () => undefined,
  set: async () => {},
  delete: async () => {},
  deleteByPrefix: async () => 0,
  has: async () => false,
};

/**
 * The provider of the boot phase, until the plugin of the selected backend has
 * registered (cache plugins initialize before the others). It behaves like {@link nullProvider}, except that a
 * DELETE is remembered and carried out on the backend once it serves. Dropping
 * it would be wrong, not just slow: a shared cache keeps its values across a
 * restart, so an invalidation made while starting (a new version changed what a
 * cached value means) has to reach it.
 *
 * Values are not remembered: another pod may have changed the data by the time
 * they would be written.
 */
class BootCacheProvider implements CacheProvider {
  private readonly keys = new Set<string>();
  private readonly prefixes = new Set<string>();
  get = nullProvider.get;
  set = nullProvider.set;
  has = nullProvider.has;
  delete = async ({ key }: { key: string }): Promise<void> => {
    this.keys.add(key);
  };
  deleteByPrefix = async ({ prefix }: { prefix: string }): Promise<number> => {
    this.prefixes.add(prefix);
    return 0;
  };
  /** Carry the remembered deletes out on the backend that serves now. */
  async replay({ provider }: { provider: CacheProvider }): Promise<void> {
    for (const prefix of this.prefixes) await provider.deleteByPrefix({ prefix });
    for (const key of this.keys) await provider.delete({ key });
    this.prefixes.clear();
    this.keys.clear();
  }
}

/**
 * CacheManagerImpl handles cache provider lifecycle and backend switching.
 *
 * `getProvider()` returns a single stable proxy whose methods delegate to
 * whichever provider is currently active. This means:
 *
 *  - Plugins that capture the proxy at init time (e.g. via
 *    `createCachedScope`) keep functioning across backend switches and
 *    don't write into orphaned providers.
 *  - The Infrastructure runtime panel reads stats from the same instance
 *    plugins write to - no split-brain.
 *
 * Nothing here knows a backend by its id: the backend the platform starts with
 * is the one that declares `isDefault`, and what the UI warns about comes from
 * the declared `capabilities`. A stored active id (`"memory"`, `"redis"`) is
 * data and keeps resolving through the registry.
 *
 * Lifecycle: the provider is built from the registered plugin and CLOSED
 * (`provider.close`) when the backend is switched, on shutdown and when the
 * plugin that contributed it is uninstalled. After an uninstall the manager
 * serves the empty `nullProvider`, logs an error and reports `"unavailable"`;
 * it never keeps calling a backend whose code is gone. When the plugin comes
 * back (reinstall), the provider is rebuilt from the stored config.
 */
export class CacheManagerImpl implements CacheManager {
  /** The stored active backend id; `undefined` until a backend was chosen. */
  private pointerId: string | undefined;
  /** The config of the active backend; `undefined` until resolved. */
  private activeConfig: unknown;
  private configVersion: number = 0;
  /** The stored choice was read, so a registering backend can be recognized. */
  private selectionLoaded = false;
  /** The selected backend starting because its plugin registered during boot. */
  private starting: Promise<void> | undefined;
  private readonly bootProvider = new BootCacheProvider();
  private activeProvider: CacheProvider = this.bootProvider;
  /** Why the active backend is not serving (`undefined` while it is). */
  private unavailableReason: string | undefined;
  /** Loading the backend failed; the poll loop tries again. */
  private retryPending = false;
  private readonly providerProxy: CacheProvider;
  /** Typed reads of the pointer over the same config store. */
  private readonly settings: SettingsService;
  private readonly unsubscribeRegistry: () => void;
  private pollingInterval: ReturnType<typeof setInterval> | undefined;

  constructor(
    private registry: CachePluginRegistryImpl,
    private configService: ConfigService,
    private logger: Logger,
    /** Serializes backend switches across instances. */
    private readonly locks: Pick<AdvisoryLockService, "withXactLock">,
  ) {
    this.settings = createSettingsService({ config: configService });
    this.providerProxy = this.createProviderProxy();
    this.unsubscribeRegistry = registry.subscribe({
      listener: {
        onRegistered: ({ plugin }) => this.handleBackendRegistered({ plugin }),
        onRemoved: ({ plugin, ownerPluginId }) =>
          this.handleBackendRemoved({ plugin, ownerPluginId }),
      },
    });
  }

  private createProviderProxy(): CacheProvider {
    return {
      get: <T>(args: { key: string }) => this.activeProvider.get<T>(args),
      set: <T>(args: { key: string; value: T; ttlMs?: number }) =>
        this.activeProvider.set<T>(args),
      delete: (args) => this.activeProvider.delete(args),
      deleteByPrefix: (args) => this.activeProvider.deleteByPrefix(args),
      has: (args) => this.activeProvider.has(args),
      isShared: () =>
        this.registry.getPlugin(this.resolveActiveId())?.capabilities
          .distributed ?? false,
      getStats: async (): Promise<CacheStats> => {
        const provider = this.activeProvider;
        if (provider.getStats) {
          return provider.getStats();
        }
        return {
          keyCount: null,
          sizeBytes: null,
          hits: null,
          misses: null,
          scope: "instance",
        };
      },
      listEntries: async (args: ListEntriesOptions): Promise<ListEntriesResult> => {
        const provider = this.activeProvider;
        if (!provider.listEntries) {
          return { items: [], total: 0, hasMore: false };
        }
        return provider.listEntries(args);
      },
    };
  }

  /** The id of the backend that is (or should be) active. */
  private resolveActiveId(): string {
    return this.pointerId ?? this.registry.getDefaultPlugin()?.id ?? "";
  }

  /**
   * Read which backend is selected. The host calls this BEFORE it loads plugins:
   * the backend then serves as soon as its plugin registered, so what the
   * plugins after it cache in `init` lands in the selected one.
   */
  async loadSelection(): Promise<void> {
    const pointer = await this.settings.find(activeCachePointerSettings);
    if (pointer) {
      this.pointerId = pointer.activePluginId;
      this.configVersion = pointer.version;
    }
    this.selectionLoaded = true;
  }

  /** Every plugin registered: serve the selected backend, or say why not. */
  async loadConfiguration(): Promise<void> {
    if (!this.selectionLoaded) {
      try {
        await this.loadSelection();
      } catch (error) {
        this.markLoadFailed({ error });
        return;
      }
    }
    await this.starting;
    if (this.activeProvider === this.bootProvider) await this.start();
  }

  /**
   * The database could not be read. The cache stays empty (and keeps
   * remembering deletes while it is the boot one) until the poll loop
   * manages to load it.
   */
  private markLoadFailed({ error }: { error: unknown }): void {
    this.retryPending = true;
    this.unavailableReason = `The settings of the cache could not be loaded: ${extractErrorMessage(error)}`;
    this.logger.error("Failed to load cache configuration", error);
  }

  private async start(): Promise<void> {
    try {
      const activeId = this.resolveActiveId();
      const plugin = this.registry.getPlugin(activeId);
      if (plugin) {
        this.activeConfig = await this.loadConfigOf({ plugin });
      }
      this.logger.info(
        `📦 Cache backend: ${activeId}${this.pointerId === undefined ? " (the default)" : ""}`,
      );

      this.initializeProvider();
      this.retryPending = false;
      await this.bootProvider.replay({ provider: this.activeProvider });
    } catch (error) {
      if (this.activeProvider === this.bootProvider) {
        this.markLoadFailed({ error });
      } else {
        // A backend that serves but could not be cleaned.
        this.logger.error("Failed to carry out pending cache deletes", error);
      }
    } finally {
      this.starting = undefined;
    }
  }

  /** The stored config of `plugin`, or its schema defaults. */
  private async loadConfigOf({
    plugin,
  }: {
    plugin: CachePlugin<unknown>;
  }): Promise<unknown> {
    const stored = await this.configService.get({
      id: plugin.id,
      config: plugin.config,
    });
    return stored ?? plugin.config.safeValidate({}).data ?? {};
  }

  /** Build the provider of the active backend, or report why there is none. */
  private initializeProvider(): void {
    const activeId = this.resolveActiveId();
    const plugin = this.registry.getPlugin(activeId);
    if (!plugin) {
      this.markUnavailable({
        reason:
          activeId === ""
            ? "No cache is installed."
            : "The plugin of the chosen cache is not installed. Install it, or choose another cache.",
      });
      return;
    }

    try {
      this.activeProvider = plugin.createProvider({
        config: this.activeConfig ?? plugin.config.safeValidate({}).data,
        logger: this.logger,
      });
      this.unavailableReason = undefined;
    } catch (error) {
      this.activeProvider = nullProvider;
      this.markUnavailable({
        reason: `${plugin.label} could not start: ${extractErrorMessage(error)}`,
      });
    }
  }

  private markUnavailable({ reason }: { reason: string }): void {
    if (this.activeProvider === this.bootProvider) {
      this.activeProvider = nullProvider;
    }
    this.unavailableReason = reason;
    this.logger.error(`Cache unavailable, serving an empty cache: ${reason}`);
  }

  /** Close a provider; a failing close is logged, never thrown. */
  private async closeProvider({
    provider,
  }: {
    provider: CacheProvider;
  }): Promise<void> {
    try {
      await provider.close?.();
    } catch (error) {
      this.logger.error("Failed to close the cache provider", error);
    }
  }

  /** A backend was registered; rebuild when it is the active one and was missing. */
  private handleBackendRegistered({
    plugin,
  }: {
    plugin: CachePlugin<unknown>;
  }): void {
    if (plugin.id !== this.resolveActiveId()) return;
    if (this.selectionLoaded && this.activeProvider === this.bootProvider) {
      this.starting ??= this.start();
      return;
    }
    if (this.unavailableReason === undefined) return;
    void (async () => {
      try {
        this.activeConfig = await this.loadConfigOf({ plugin });
        this.initializeProvider();
        if (this.unavailableReason === undefined) {
          this.logger.info(`📦 Cache backend '${plugin.id}' is available again`);
        }
      } catch (error) {
        this.retryPending = true;
        this.logger.error(`Failed to restore cache backend '${plugin.id}'`, error);
      }
    })();
  }

  /**
   * The plugin that contributed a backend was uninstalled: drop the provider
   * built from it (it would otherwise keep serving a backend whose code is
   * gone), close it, and say so.
   */
  private handleBackendRemoved({
    plugin,
    ownerPluginId,
  }: {
    plugin: CachePlugin<unknown>;
    ownerPluginId: string;
  }): void {
    if (plugin.id !== this.resolveActiveId() || this.unavailableReason !== undefined) {
      return;
    }
    const provider = this.activeProvider;
    this.activeProvider = nullProvider;
    this.markUnavailable({
      reason: `${plugin.label} was removed with its plugin. Choose another cache.`,
    });
    this.logger.warn(`Plugin '${ownerPluginId}' with cache '${plugin.id}' was uninstalled.`);
    void this.closeProvider({ provider });
  }

  /**
   * Returns the stable proxy. The same instance is returned for the
   * lifetime of the manager, so callers can safely capture it once.
   */
  getProvider(): CacheProvider {
    return this.providerProxy;
  }

  getActivePlugin(): string {
    return this.resolveActiveId();
  }

  getActiveState(): CacheActiveState {
    const pluginId = this.resolveActiveId();
    return this.unavailableReason === undefined
      ? { status: "active", pluginId }
      : { status: "unavailable", pluginId, reason: this.unavailableReason };
  }

  getPlugins(): CachePlugin<unknown>[] {
    return this.registry.getPlugins();
  }

  getPlugin(id: string): CachePlugin<unknown> | undefined {
    return this.registry.getPlugin(id);
  }

  async getConfigView({ pluginId }: { pluginId: string }): Promise<ConfigView> {
    const plugin = this.registry.getPlugin(pluginId);
    if (!plugin) return { config: {}, storedSecretFields: [] };
    return await readConfigView({
      configService: this.configService,
      id: plugin.id,
      config: plugin.config,
    });
  }

  getActiveConfig(): unknown {
    return this.activeConfig;
  }

  async testBackend({
    pluginId,
    config,
  }: {
    pluginId: string;
    config: unknown;
  }): Promise<ConnectionTestResult> {
    const plugin = this.registry.getPlugin(pluginId);
    if (!plugin) {
      throw pluginError({
        code: "CSP716",
        message: "This cache is not installed. Install the plugin that provides it, or choose another cache.",
      });
    }
    const validated = await validateSubmittedConfig({
      configService: this.configService,
      id: pluginId,
      config: plugin.config,
      submitted: config,
    });
    return this.probeBackend({ plugin, config: validated });
  }

  /** Test a backend with a complete config (its secrets filled in). */
  private async probeBackend({
    plugin,
    config: validated,
  }: {
    plugin: CachePlugin<unknown>;
    config: unknown;
  }): Promise<ConnectionTestResult> {
    return runConnectionTest({
      test: async () => {
        // A throwing createProvider is a failed outcome via runConnectionTest.
        const provider = plugin.createProvider({
          config: validated,
          logger: this.logger,
        });
        try {
          if (provider.testConnection) {
            return await provider.testConnection();
          }
          // A backend with nothing to connect to is probed with a round trip.
          await provider.set({ key: "__test__", value: true, ttlMs: 1000 });
          await provider.delete({ key: "__test__" });
          return { ok: true, message: "The cache backend is ready." };
        } finally {
          await this.closeProvider({ provider });
        }
      },
    });
  }

  async setActiveBackend({
    pluginId,
    config,
  }: {
    pluginId: string;
    config: unknown;
  }): Promise<void> {
    const newPlugin = this.registry.getPlugin(pluginId);
    if (!newPlugin) {
      throw pluginError({
        code: "CSP716",
        message: "This cache is not installed. Install the plugin that provides it, or choose another cache.",
      });
    }

    const validated = await validateSubmittedConfig({
      configService: this.configService,
      id: pluginId,
      config: newPlugin.config,
      submitted: config,
    });

    this.logger.info("🔍 Testing new cache provider...");
    const result = await this.probeBackend({
      plugin: newPlugin,
      config: validated,
    });
    if (!result.ok) {
      this.logger.error(`❌ Cache provider test failed: ${result.message}`);
      throw new Error(
        `Failed to create cache provider: ${result.details ?? result.message}`,
      );
    }
    this.logger.info("✅ Cache provider test successful");

    const newProvider = newPlugin.createProvider({
      config: validated,
      logger: this.logger,
    });

    // Persist first: a failed save then leaves EVERY pod on the old backend,
    // instead of this one alone on the new (and the caches out of step).
    // Under a cluster-wide lock, so two switches never get the same version
    // and every instance follows the one saved last.
    let version: number;
    try {
      version = await this.locks.withXactLock({
        key: "core.cache.switch",
        fn: async () => {
          const stored = await this.settings.find(activeCachePointerSettings);
          const next = Math.max(this.configVersion, stored?.version ?? 0) + 1;
          await this.configService.set({
            id: pluginId,
            config: newPlugin.config,
            data: validated,
            complete: true,
          });
          await this.settings.set({
            def: activeCachePointerSettings,
            value: { activePluginId: pluginId, version: next },
          });
          return next;
        },
      });
    } catch (error) {
      await this.closeProvider({ provider: newProvider });
      throw error;
    }

    const oldProvider = this.activeProvider;
    const oldPluginId = this.resolveActiveId();
    this.pointerId = pluginId;
    this.activeConfig = validated;
    this.configVersion = version;
    this.activeProvider = newProvider;
    this.unavailableReason = undefined;
    this.retryPending = false;
    this.selectionLoaded = true;
    await this.closeProvider({ provider: oldProvider });

    this.logger.info(`✅ Cache backend switched: ${oldPluginId} → ${pluginId}`);
  }

  /**
   * Follow backend switches made on OTHER pods. The active-backend pointer is
   * shared (one database row with a version); a pod that did not perform the
   * switch notices the new version here and swaps its own provider, so no pod
   * keeps writing to the previous backend until it restarts.
   */
  startPolling(intervalMs: number = 5000): void {
    if (this.pollingInterval) return;
    this.logger.debug(`Starting cache config polling every ${intervalMs}ms`);
    this.pollingInterval = setInterval(() => {
      void this.pollOnce();
    }, intervalMs);
  }

  /** One poll step (the interval body; exposed for tests). */
  async pollOnce(): Promise<void> {
    try {
      const pointer = await this.settings.find(activeCachePointerSettings);
      // Version and id: an instance of an older release can write a version
      // another one already used.
      if (
        !pointer ||
        (pointer.version === this.configVersion &&
          pointer.activePluginId === this.pointerId)
      ) {
        if (this.retryPending) await this.retryLoad();
        return;
      }
      this.logger.info(
        `🔄 Cache configuration changed (v${this.configVersion} → v${pointer.version}), reloading...`,
      );
      const plugin = this.registry.getPlugin(pointer.activePluginId);
      // Read before anything changes: when it fails, this pod keeps its cache
      // and its version, and the next poll tries again.
      const config = plugin ? await this.loadConfigOf({ plugin }) : undefined;
      const previous = this.activeProvider;
      this.pointerId = pointer.activePluginId;
      this.configVersion = pointer.version;
      this.activeProvider = nullProvider;
      this.retryPending = false;
      this.selectionLoaded = true;
      if (plugin) {
        this.activeConfig = config;
        this.initializeProvider();
      } else {
        this.markUnavailable({
          reason: "The plugin of the chosen cache is not installed. Install it, or choose another cache.",
        });
      }
      await this.closeProvider({ provider: previous });
    } catch (error) {
      this.logger.error("Error polling cache config", error);
    }
  }

  /** Load the backend again after a failed attempt. */
  private async retryLoad(): Promise<void> {
    this.selectionLoaded = true;
    if (this.activeProvider === this.bootProvider) {
      await this.start();
      return;
    }
    const plugin = this.registry.getPlugin(this.resolveActiveId());
    if (!plugin) return;
    this.activeConfig = await this.loadConfigOf({ plugin });
    this.initializeProvider();
    this.retryPending = false;
  }

  async shutdown(): Promise<void> {
    this.logger.info("🛑 Shutting down cache provider...");
    if (this.pollingInterval) {
      clearInterval(this.pollingInterval);
      this.pollingInterval = undefined;
    }
    this.unsubscribeRegistry();
    const provider = this.activeProvider;
    this.activeProvider = nullProvider;
    await this.closeProvider({ provider });
    this.logger.info("✅ Cache provider shut down");
  }
}
