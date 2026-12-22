import { createSettingsService } from "@checkstack/backend-api/host";
import type {
  Queue,
  QueueActiveState,
  QueueManager,
  QueuePlugin,
  SwitchResult,
  RecurringJobInfo,
  QueueStats,
  JobSummary,
  ListJobsOptions,
  ListJobsResult,
} from "@checkstack/queue-api";
import type { QueuePluginRegistryImpl } from "./queue-plugin-registry";
import {
  type Logger,
  type ConfigService,
  type SettingsService,
} from "@checkstack/backend-api";
import { z } from "zod";
import { QueueProxy } from "./queue-proxy";
import { withKeptSecrets } from "./kept-secrets";
import {
  countLabel,
  defineSettings,
  extractErrorMessage,
  runConnectionTest,
  type ConnectionTestResult,
} from "@checkstack/common";

// The active backend pointer, with a version for multi-instance coordination.
// An INTERNAL settings store: a row that was never saved means "no backend
// chosen yet" (the registry's declared default backend), so it is read with
// `find`. The id is the PERSISTED config id.
const activePluginPointerSettings = defineSettings({
  id: "queue:active",
  version: 1,
  schema: z.object({
    activePluginId: z.string(),
    version: z.number(),
  }),
  default: { activePluginId: "", version: 0 },
});
type ActivePluginPointer = z.infer<typeof activePluginPointerSettings.schema>;

/**
 * QueueManagerImpl handles queue creation, backend switching, and multi-instance coordination.
 *
 * Features:
 * - Returns stable QueueProxy instances that survive backend switches
 * - Polls config for changes to support multi-instance coordination
 * - Handles graceful migration of recurring jobs when switching backends
 *
 * Nothing here knows a backend by its id: the backend a fresh install starts on
 * is the one that declares `isDefault`, and what the UI warns about comes from
 * the declared `capabilities`. A stored active id (`"memory"`, `"bullmq"`) is
 * data and keeps resolving through the registry.
 *
 * Lifecycle: when the plugin that contributed the ACTIVE backend is
 * uninstalled, the manager stops the queues it built from it, drops them (every
 * proxy loses its delegate, so an enqueue fails loudly with the reason instead
 * of reaching a dead backend), logs an error and reports `"unavailable"`.
 * When the plugin comes back (reinstall) the queues are rebuilt from the stored
 * config and every stored subscription is re-applied.
 */
export class QueueManagerImpl implements QueueManager {
  /** The stored active backend id; `undefined` until a backend was chosen. */
  private pointerId: string | undefined;
  /** The config of the active backend; `undefined` until resolved. */
  private activeConfig: unknown;
  private configVersion: number = 0;
  /** Why the active backend is not serving (`undefined` while it is). */
  private unavailableReason: string | undefined;

  // Stable queue proxies - survive backend switches
  private queueProxies = new Map<string, QueueProxy<unknown>>();

  // Polling
  private pollingInterval: ReturnType<typeof setInterval> | undefined =
    undefined;

  /** Typed reads of the pointer over the same config store. */
  private readonly settings: SettingsService;
  private readonly unsubscribeRegistry: () => void;

  constructor(
    private registry: QueuePluginRegistryImpl,
    private configService: ConfigService,
    private logger: Logger,
  ) {
    this.settings = createSettingsService({ config: configService });
    this.unsubscribeRegistry = registry.subscribe({
      listener: {
        onRegistered: ({ plugin }) => this.handleBackendRegistered({ plugin }),
        onRemoved: ({ plugin, ownerPluginId }) =>
          this.handleBackendRemoved({ plugin, ownerPluginId }),
      },
    });
  }

  /** The id of the backend that is (or should be) active. */
  private resolveActiveId(): string {
    return this.pointerId ?? this.registry.getDefaultPlugin()?.id ?? "";
  }

  /** The stored config of `plugin`, or its schema defaults. */
  private async loadConfigOf({
    plugin,
  }: {
    plugin: QueuePlugin<unknown>;
  }): Promise<unknown> {
    const stored = await this.configService.get({
      id: plugin.id,
      config: plugin.config,
    });
    return stored ?? this.defaultConfigOf({ plugin });
  }

  private defaultConfigOf({ plugin }: { plugin: QueuePlugin<unknown> }): unknown {
    return plugin.config.safeValidate({}).data ?? {};
  }

  async loadConfiguration(): Promise<void> {
    try {
      // Load active plugin pointer
      const pointer = await this.settings.find(activePluginPointerSettings);

      if (pointer) {
        this.pointerId = pointer.activePluginId;
        this.configVersion = pointer.version;
      }

      // Load the actual config for the active backend
      const activeId = this.resolveActiveId();
      const plugin = this.registry.getPlugin(activeId);
      if (plugin) {
        this.activeConfig = await this.loadConfigOf({ plugin });
      }

      if (pointer) {
        this.logger.info(
          `📋 Loaded queue configuration: plugin=${activeId}, version=${this.configVersion}`,
        );
      } else {
        this.logger.info(
          `📋 No queue configuration found, using the default backend: plugin=${activeId}`,
        );
      }
    } catch (error) {
      this.logger.error("Failed to load queue configuration", error);
      // Continue with defaults
    }
  }

  getQueue<T>(name: string): Queue<T> {
    let proxy = this.queueProxies.get(name) as QueueProxy<T> | undefined;

    if (!proxy) {
      proxy = new QueueProxy<T>(name);
      this.queueProxies.set(name, proxy as QueueProxy<unknown>);

      // If we already know which backend is active (configuration loaded, or
      // the declared default of a fresh install), create the delegate now.
      if (this.configVersion > 0 || this.pointerId === undefined) {
        this.initializeQueueProxy(proxy, name);
      }
    }

    return proxy;
  }

  private initializeQueueProxy<T>(proxy: QueueProxy<T>, name: string): void {
    const activeId = this.resolveActiveId();
    const plugin = this.registry.getPlugin(activeId);
    if (!plugin) {
      this.logger.warn(
        `Queue plugin '${activeId}' not found, deferring queue creation`,
      );
      return;
    }

    const queue = plugin.createQueue<T>({
      name,
      config: this.activeConfig ?? this.defaultConfigOf({ plugin }),
      logger: this.logger,
    });
    proxy.switchDelegate(queue).catch((error) => {
      this.logger.error(`Failed to initialize queue '${name}'`, error);
    });
  }

  /** A backend was registered; rebuild the queues when it is the active one and was missing. */
  private handleBackendRegistered({
    plugin,
  }: {
    plugin: QueuePlugin<unknown>;
  }): void {
    if (this.unavailableReason === undefined || plugin.id !== this.resolveActiveId()) {
      return;
    }
    void (async () => {
      try {
        this.activeConfig = await this.loadConfigOf({ plugin });
        this.unavailableReason = undefined;
        for (const [name, proxy] of this.queueProxies.entries()) {
          await proxy.switchDelegate(
            plugin.createQueue({
              name,
              config: this.activeConfig,
              logger: this.logger,
            }),
          );
        }
        this.logger.info(`📋 Queue backend '${plugin.id}' is available again`);
      } catch (error) {
        this.logger.error(`Failed to restore queue backend '${plugin.id}'`, error);
      }
    })();
  }

  /**
   * The plugin that contributed a backend was uninstalled: stop and drop the
   * queues built from it (they would otherwise keep serving a backend whose
   * code is gone), and say so.
   */
  private handleBackendRemoved({
    plugin,
    ownerPluginId,
  }: {
    plugin: QueuePlugin<unknown>;
    ownerPluginId: string;
  }): void {
    if (plugin.id !== this.resolveActiveId() || this.unavailableReason !== undefined) {
      return;
    }
    const reason = `The active queue backend '${plugin.id}' was removed because plugin '${ownerPluginId}' was uninstalled.`;
    this.unavailableReason = reason;
    this.logger.error(`Queue unavailable, jobs cannot be enqueued: ${reason}`);
    for (const [name, proxy] of this.queueProxies.entries()) {
      void proxy.detach({ reason }).catch((error: unknown) => {
        this.logger.error(`Failed to stop queue ${name}`, error);
      });
    }
  }

  getActiveState(): QueueActiveState {
    const pluginId = this.resolveActiveId();
    if (this.unavailableReason !== undefined) {
      return { status: "unavailable", pluginId, reason: this.unavailableReason };
    }
    if (!this.registry.getPlugin(pluginId)) {
      return {
        status: "unavailable",
        pluginId,
        reason:
          pluginId === ""
            ? "No queue backend is installed."
            : `The active queue backend '${pluginId}' is not installed.`,
      };
    }
    return { status: "active", pluginId };
  }

  getActivePlugin(): string {
    return this.resolveActiveId();
  }

  getPlugins(): QueuePlugin<unknown>[] {
    return this.registry.getPlugins();
  }

  getPlugin(id: string): QueuePlugin<unknown> | undefined {
    return this.registry.getPlugin(id);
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
      throw new Error(`Plugin '${pluginId}' not found`);
    }
    const validated = plugin.config.validate(
      await withKeptSecrets({
        configService: this.configService,
        id: pluginId,
        config: plugin.config,
        submitted: config,
      }),
    );
    return this.probeBackend({ plugin, config: validated });
  }

  /** Test a backend with a complete config (its secrets filled in). */
  private async probeBackend({
    plugin,
    config: validated,
  }: {
    plugin: QueuePlugin<unknown>;
    config: unknown;
  }): Promise<ConnectionTestResult> {
    return runConnectionTest({
      test: async () => {
        // A throwing createQueue is a failed outcome via runConnectionTest.
        const testQueue = plugin.createQueue({
          name: "__connection_test__",
          config: validated,
          logger: this.logger,
        });
        try {
          return await testQueue.testConnection();
        } finally {
          await testQueue.stop().catch((error: unknown) => {
            this.logger.warn(
              `Failed to stop the connection-test queue: ${extractErrorMessage(error)}`,
            );
          });
        }
      },
    });
  }

  async setActiveBackend({
    pluginId,
    config: submitted,
  }: {
    pluginId: string;
    config: unknown;
  }): Promise<SwitchResult> {
    const warnings: string[] = [];

    // 1. Validate plugin exists
    const newPlugin = this.registry.getPlugin(pluginId);
    if (!newPlugin) {
      throw new Error(`Plugin '${pluginId}' not found`);
    }

    // 2. Keep the stored secrets the form left blank, then validate
    const config = await withKeptSecrets({
      configService: this.configService,
      id: pluginId,
      config: newPlugin.config,
      submitted,
    });
    newPlugin.config.validate(config);

    // 3. Test connection
    this.logger.info("🔍 Testing queue connection...");
    const outcome = await this.probeBackend({
      plugin: newPlugin,
      config: newPlugin.config.validate(config),
    });
    if (!outcome.ok) {
      this.logger.error(`❌ Connection test failed: ${outcome.message}`);
      throw new Error(
        `Failed to connect to queue: ${outcome.details ?? outcome.message}`,
      );
    }
    this.logger.info("✅ Connection test successful");

    // 4. Check for in-flight jobs and warn
    const inFlightCount = await this.getInFlightJobCount();
    if (inFlightCount > 0) {
      warnings.push(
        `${countLabel({ count: inFlightCount, singular: "job" })} are currently in-flight and may be disrupted`,
      );
      this.logger.warn(
        `⚠️ ${inFlightCount} in-flight jobs detected during backend switch`,
      );
    }

    // 5. Collect recurring jobs for migration
    const oldPlugin = this.registry.getPlugin(this.resolveActiveId());
    const recurringJobs = await this.listAllRecurringJobs();
    let migratedRecurringJobs = 0;

    // 6. Stop all current queues gracefully
    this.logger.info("🛑 Stopping current queues...");
    for (const [name, proxy] of this.queueProxies.entries()) {
      this.logger.debug(`Stopping queue: ${name}`);
      await proxy.stop().catch((error) => {
        this.logger.error(`Failed to stop queue ${name}`, error);
      });
    }

    // 7. Update internal state
    const oldPluginId = this.resolveActiveId();
    this.pointerId = pluginId;
    this.activeConfig = config;
    this.configVersion++;
    this.unavailableReason = undefined;

    // 8. Create new queues and switch delegates
    this.logger.info("🔄 Switching to new backend...");
    for (const [name, proxy] of this.queueProxies.entries()) {
      const newQueue = newPlugin.createQueue({
        name,
        config,
        logger: this.logger,
      });
      await proxy.switchDelegate(newQueue);
    }

    // 9. Migrate recurring jobs
    if (recurringJobs.length > 0 && oldPlugin && pluginId !== oldPluginId) {
      this.logger.info(
        `📦 Migrating ${recurringJobs.length} recurring jobs...`,
      );

      for (const job of recurringJobs) {
        try {
          // Get the proxy for this queue
          const proxy = this.queueProxies.get(job.queueName);
          if (proxy) {
            // Get details from old implementation (via proxy's old delegate before switch)
            // Since we already switched, we need to get this from the collected info
            const details = await proxy.getRecurringJobDetails({ jobId: job.jobId });
            if (details) {
              // Use if/else to properly satisfy XOR type constraint
              // eslint-disable-next-line unicorn/prefer-ternary
              if ("cronPattern" in details && details.cronPattern) {
                await proxy.scheduleRecurring({
                  data: details.data as unknown,
                  options: {
                    jobId: details.jobId,
                    priority: details.priority,
                    cronPattern: details.cronPattern,
                  },
                });
              } else {
                await proxy.scheduleRecurring({
                  data: details.data as unknown,
                  options: {
                    jobId: details.jobId,
                    priority: details.priority,
                    intervalSeconds: details.intervalSeconds!,
                  },
                });
              }
              migratedRecurringJobs++;
            }
          }
        } catch (error) {
          this.logger.error(
            `Failed to migrate recurring job ${job.jobId}`,
            error,
          );
          warnings.push(`Failed to migrate recurring job: ${job.jobId}`);
        }
      }
    }

    // 10. Save configuration
    await this.configService.set({
      id: pluginId,
      config: newPlugin.config,
      data: config,
      complete: true,
    });

    await this.settings.set({
      def: activePluginPointerSettings,
      value: {
        activePluginId: pluginId,
        version: this.configVersion,
      },
    });

    this.logger.info(`✅ Queue backend switched: ${oldPluginId} → ${pluginId}`);

    return {
      success: true,
      migratedRecurringJobs,
      warnings,
    };
  }

  async getInFlightJobCount(): Promise<number> {
    let total = 0;
    for (const proxy of this.queueProxies.values()) {
      try {
        const delegate = proxy.getDelegate();
        if (delegate) {
          total += await delegate.getInFlightCount();
        }
      } catch {
        // Queue may not be initialized yet
      }
    }
    return total;
  }

  async getAggregatedStats(): Promise<QueueStats> {
    // The narrowest scope wins: if any queue reports `instance`, the
    // aggregate cannot claim cluster-wide accuracy.
    let scope: "instance" | "cluster" = "cluster";
    let sawAny = false;
    const aggregated: Omit<QueueStats, "scope"> = {
      pending: 0,
      processing: 0,
      completed: 0,
      failed: 0,
      consumerGroups: 0,
    };

    for (const proxy of this.queueProxies.values()) {
      try {
        const delegate = proxy.getDelegate();
        if (delegate) {
          const stats = await delegate.getStats();
          aggregated.pending += stats.pending;
          aggregated.processing += stats.processing;
          aggregated.completed += stats.completed;
          aggregated.failed += stats.failed;
          aggregated.consumerGroups += stats.consumerGroups;
          if (stats.scope === "instance") {
            scope = "instance";
          }
          sawAny = true;
        }
      } catch {
        // Queue may not be initialized yet
      }
    }

    return { ...aggregated, scope: sawAny ? scope : "instance" };
  }

  /**
   * Aggregate `listJobs` across every queue proxy. For deployments with a
   * single queue (the common case) this is a straight pass-through; with
   * multiple queues we over-fetch [0, offset+limit) per queue, merge-sort
   * by the same key the per-queue impls use, then slice the requested
   * window. Sort key:
   *  - completed/failed → finishedAt desc (most-recent first)
   *  - active           → startedAt asc (oldest still-running first)
   *  - waiting/delayed  → enqueuedAt asc (FIFO)
   */
  async listJobs(opts: ListJobsOptions): Promise<ListJobsResult> {
    const limit = Math.max(0, opts.limit);
    const offset = Math.max(0, opts.offset);
    if (limit === 0) {
      return { items: [], total: 0, hasMore: false };
    }

    const fetchUpTo = offset + limit;
    const merged: JobSummary[] = [];
    let totalSum = 0;
    let totalIsNull = false;

    for (const proxy of this.queueProxies.values()) {
      try {
        const delegate = proxy.getDelegate();
        if (delegate) {
          const part = await delegate.listJobs({
            state: opts.state,
            offset: 0,
            limit: fetchUpTo,
          });
          merged.push(...part.items);
          if (part.total === null) {
            totalIsNull = true;
          } else {
            totalSum += part.total;
          }
        }
      } catch {
        // Queue may not be initialized yet
      }
    }

    const sortKey = (j: JobSummary): number => {
      if (opts.state === "completed" || opts.state === "failed") {
        return -(j.finishedAt?.getTime() ?? 0);
      }
      if (opts.state === "active") {
        return j.startedAt?.getTime() ?? 0;
      }
      return j.enqueuedAt.getTime();
    };
    merged.sort((a, b) => sortKey(a) - sortKey(b));

    const items = merged.slice(offset, offset + limit);
    const total = totalIsNull ? null : totalSum;
    const hasMore =
      total === null
        ? merged.length > offset + items.length
        : offset + items.length < total;

    return { items, total, hasMore };
  }

  async listAllRecurringJobs(): Promise<RecurringJobInfo[]> {
    const jobs: RecurringJobInfo[] = [];

    for (const [queueName, proxy] of this.queueProxies.entries()) {
      try {
        const delegate = proxy.getDelegate();
        if (delegate) {
          const jobIds = await delegate.listRecurringJobs();
          for (const jobId of jobIds) {
            const details = await delegate.getRecurringJobDetails({ jobId });
            if (details) {
              // Extract schedule from details (XOR pattern - one must be defined)
              const schedule =
                "cronPattern" in details
                  ? { cronPattern: details.cronPattern }
                  : { intervalSeconds: details.intervalSeconds };

              jobs.push({
                queueName,
                jobId,
                nextRunAt: details.nextRunAt,
                ...schedule,
              } as RecurringJobInfo);
            }
          }
        }
      } catch {
        // Queue may not be initialized yet
      }
    }

    return jobs;
  }

  startPolling(intervalMs: number = 5000): void {
    if (this.pollingInterval) {
      return; // Already polling
    }

    this.logger.debug(`Starting queue config polling every ${intervalMs}ms`);

    this.pollingInterval = setInterval(async () => {
      try {
        const pointer = await this.settings.find(activePluginPointerSettings);

        if (pointer && pointer.version !== this.configVersion) {
          this.logger.info(
            `🔄 Queue configuration changed (v${this.configVersion} → v${pointer.version}), reloading...`,
          );
          await this.reloadConfiguration(pointer);
        }
      } catch (error) {
        this.logger.error("Error polling queue config", error);
      }
    }, intervalMs);
  }

  private async reloadConfiguration(
    pointer: ActivePluginPointer,
  ): Promise<void> {
    // Load new plugin config
    const plugin = this.registry.getPlugin(pointer.activePluginId);
    if (!plugin) {
      this.logger.error(
        `Queue plugin '${pointer.activePluginId}' not found during reload`,
      );
      return;
    }

    const config = await this.configService.get({ id: pointer.activePluginId, config: plugin.config });

    if (!config) {
      this.logger.error(
        `Failed to load config for plugin '${pointer.activePluginId}'`,
      );
      return;
    }

    // Stop and switch all queues
    for (const [name, proxy] of this.queueProxies.entries()) {
      try {
        const newQueue = plugin.createQueue({
          name,
          config,
          logger: this.logger,
        });
        await proxy.switchDelegate(newQueue);
      } catch (error) {
        this.logger.error(`Failed to switch queue '${name}'`, error);
      }
    }

    // Update state
    this.pointerId = pointer.activePluginId;
    this.activeConfig = config;
    this.configVersion = pointer.version;
    this.unavailableReason = undefined;

    this.logger.info(
      `✅ Queue configuration reloaded: plugin=${this.pointerId}`,
    );
  }

  async shutdown(): Promise<void> {
    this.unsubscribeRegistry();
    // Stop polling
    if (this.pollingInterval) {
      clearInterval(this.pollingInterval);
      this.pollingInterval = undefined;
    }

    // Stop all queues
    this.logger.info("🛑 Shutting down all queues...");
    for (const [name, proxy] of this.queueProxies.entries()) {
      try {
        await proxy.stop();
        this.logger.debug(`Stopped queue: ${name}`);
      } catch (error) {
        this.logger.error(`Failed to stop queue ${name}`, error);
      }
    }

    this.logger.info("✅ All queues shut down");
  }
}
