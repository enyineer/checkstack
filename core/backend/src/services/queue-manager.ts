import { type Logger } from "@checkstack/common";
import { pluginError } from "@checkstack/common/host";
import { createSettingsService } from "@checkstack/backend-api/host";
import type {
  Queue,
  QueueActiveState,
  QueueManager,
  QueuePlugin,
  JobLabel,
  LabeledSkippedJobs,
  ListLabeledJobsResult,
  SwitchResult,
  RecurringJobInfo,
  QueueStats,
  JobSummary,
  ListJobsOptions,
} from "@checkstack/queue-api";
import { JobLabels } from "@checkstack/queue-api/host";
import type { QueuePluginRegistryImpl } from "./queue-plugin-registry";
import {
  readConfigView,
  type ConfigView,
  type ConfigService,
  type SettingsService,
  type AdvisoryLockService,
} from "@checkstack/backend-api";
import { z } from "zod";
import { QueueProxy, type ReplacedDelegate } from "./queue-proxy";
import { validateSubmittedConfig } from "./kept-secrets";
import type { SkippedJobsRecorder } from "./skipped-jobs";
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
  /** The pointer was read: which backend is active is known. */
  private pointerLoaded = false;
  /** The active backend's config is loaded; new queues start at once. */
  private backendReady = false;
  /** Set while the active backend's config is being loaded. */
  private loadingBackend: Promise<void> | undefined;
  /** Why the active backend is not serving (`undefined` while it is). */
  private unavailableReason: string | undefined;
  /**
   * The backend (or one of its queues) failed to start; the poll loop tries
   * again and the instance reports itself as not ready meanwhile.
   */
  private startFailure: string | undefined;

  // Stable queue proxies - survive backend switches
  private queueProxies = new Map<string, QueueProxy<unknown>>();
  /** The backend and config each queue runs on, by queue name. */
  private readonly queueBackends = new Map<
    string,
    { plugin: QueuePlugin<unknown>; config: unknown }
  >();

  /** The readable names of this process's jobs. */
  private readonly jobLabels = new JobLabels();

  // Polling
  private pollingInterval: ReturnType<typeof setInterval> | undefined =
    undefined;
  private scheduleWatch: ReturnType<typeof setInterval> | undefined;
  /** How often in a row the schedules of a queue could not be checked. */
  private failedScheduleChecks = new Map<string, number>();

  /** Typed reads of the pointer over the same config store. */
  private readonly settings: SettingsService;
  private readonly unsubscribeRegistry: () => void;

  constructor(
    private registry: QueuePluginRegistryImpl,
    private configService: ConfigService,
    private logger: Logger,
    private readonly skippedJobs: SkippedJobsRecorder,
    /** Serializes backend switches across instances. */
    private readonly locks: Pick<AdvisoryLockService, "withXactLock">,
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

  /**
   * Read which backend is active. Call BEFORE any plugin is loaded: plugins
   * create their queues while the platform boots, and a queue that is created
   * before the stored choice is known would run on the wrong backend. The
   * backend itself starts as soon as its plugin registers it.
   *
   * Throws when the choice cannot be read. Going on with the default would run
   * this pod on its own in-process queue next to pods that share one.
   */
  async loadConfiguration(): Promise<void> {
    const pointer = await this.settings.find(activePluginPointerSettings);
    if (pointer) {
      this.pointerId = pointer.activePluginId;
      this.configVersion = pointer.version;
      this.logger.info(
        `📋 Active queue backend: ${pointer.activePluginId} (configuration version ${pointer.version})`,
      );
    } else {
      this.logger.info("📋 No queue backend chosen, using the default one");
    }
    this.pointerLoaded = true;
    await this.startActiveBackend();
  }

  /**
   * Load the active backend's config and start every queue that is not
   * running. Each queue starts on its own: one that fails does not keep the
   * others from running, and is tried again by the poll loop.
   */
  private startActiveBackend(): Promise<void> {
    const plugin = this.registry.getPlugin(this.resolveActiveId());
    if (!plugin || !this.pointerLoaded) return Promise.resolve();
    this.loadingBackend ??= (async () => {
      try {
        if (!this.backendReady) {
          this.activeConfig = await this.loadConfigOf({ plugin });
          this.backendReady = true;
        }
        const failures: string[] = [];
        for (const [name, proxy] of this.queueProxies) {
          try {
            await this.startQueue({ plugin, name, proxy });
          } catch (error) {
            this.logger.error(`Failed to start queue '${name}'`, error);
            failures.push(extractErrorMessage(error));
          }
        }
        if (failures.length > 0) {
          this.markStartFailed({
            reason: `Not every queue of ${plugin.label} could be started: ${failures[0]}`,
          });
          return;
        }
        this.startFailure = undefined;
        this.unavailableReason = undefined;
        this.logger.info(`📋 Queue backend '${plugin.id}' is running`);
      } catch (error) {
        this.markStartFailed({
          reason: `The settings of ${plugin.label} could not be loaded: ${extractErrorMessage(error)}`,
        });
      } finally {
        this.loadingBackend = undefined;
      }
    })();
    return this.loadingBackend;
  }

  /**
   * Bring one queue up on the active backend: attach it, move it there when a
   * switch could not, or start what did not start on it.
   */
  private async startQueue({
    plugin,
    name,
    proxy,
  }: {
    plugin: QueuePlugin<unknown>;
    name: string;
    proxy: QueueProxy<unknown>;
  }): Promise<void> {
    if (!proxy.getDelegate()) {
      await this.attachQueue({ plugin, name, proxy });
      return;
    }
    const running = this.queueBackends.get(name);
    if (running?.plugin === plugin && running.config === this.activeConfig) {
      await proxy.startFailedConsumers();
      return;
    }
    await this.moveQueue({ plugin, config: this.activeConfig, name, proxy });
  }

  /** Replace the queue behind `proxy` with one of `plugin` with `config`. */
  private async moveQueue({
    plugin,
    config,
    name,
    proxy,
  }: {
    plugin: QueuePlugin<unknown>;
    config: unknown;
    name: string;
    proxy: QueueProxy<unknown>;
  }): Promise<ReplacedDelegate> {
    const running = this.queueBackends.get(name);
    const storage =
      running?.plugin === plugin
        ? plugin.storageKey?.({ config: running.config })
        : undefined;
    const sameStorage =
      storage !== undefined && storage === plugin.storageKey?.({ config });
    const before = proxy.getDelegate();
    try {
      return await proxy.replaceDelegate({
        create: () => plugin.createQueue({ name, config, logger: this.logger }),
        sameStorage,
      });
    } finally {
      // Also when a consumer failed to start: the new queue is in place.
      if (proxy.getDelegate() !== before) {
        this.queueBackends.set(name, { plugin, config });
      }
    }
  }

  private markStartFailed({ reason }: { reason: string }): void {
    this.startFailure = reason;
    this.unavailableReason = reason;
    this.logger.error(reason);
  }

  /** Why this instance's queues do not run yet; `undefined` otherwise. */
  getStartFailure(): string | undefined {
    return this.startFailure;
  }

  private async attachQueue<T>({
    plugin,
    name,
    proxy,
  }: {
    plugin: QueuePlugin<unknown>;
    name: string;
    proxy: QueueProxy<T>;
  }): Promise<void> {
    const config = this.activeConfig;
    const queue = plugin.createQueue<T>({ name, config, logger: this.logger });
    this.queueBackends.set(name, { plugin, config });
    await proxy.attach({ queue });
  }

  getQueue<T>(name: string): Queue<T> {
    const existing = this.queueProxies.get(name) as QueueProxy<T> | undefined;
    if (existing) return existing;

    const proxy = new QueueProxy<T>({
      name,
      whenBackendReady: () => this.loadingBackend,
      labelOf: ({ scheduleId }) => this.jobLabels.labelOf({ queue: name, scheduleId }),
    });
    this.queueProxies.set(name, proxy as QueueProxy<unknown>);
    const plugin = this.registry.getPlugin(this.resolveActiveId());
    if (this.backendReady && plugin) {
      this.attachQueue({ plugin, name, proxy }).catch((error: unknown) => {
        this.markStartFailed({
          reason: `Queue '${name}' could not be started: ${extractErrorMessage(error)}`,
        });
      });
    }
    return proxy;
  }

  /** A backend was registered: at boot, or again after it was uninstalled. */
  private handleBackendRegistered({
    plugin,
  }: {
    plugin: QueuePlugin<unknown>;
  }): void {
    if (this.backendReady || plugin.id !== this.resolveActiveId()) return;
    void this.startActiveBackend();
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
    if (plugin.id !== this.resolveActiveId()) return;
    this.backendReady = false;
    this.startFailure = undefined;
    this.queueBackends.clear();
    const reason = `${plugin.label} was removed with its plugin. Choose another queue.`;
    this.unavailableReason = reason;
    this.logger.error(
      `Queue unavailable, jobs cannot be enqueued: plugin '${ownerPluginId}' with queue '${plugin.id}' was uninstalled.`,
    );
    for (const [name, proxy] of this.queueProxies.entries()) {
      void proxy.detach({ reason }).catch((error: unknown) => {
        this.logger.error(`Failed to stop queue ${name}`, error);
      });
    }
  }

  recordSkippedJob(args: {
    queue: string;
    consumerGroup: string;
    dueAt: Date;
  }): void {
    this.skippedJobs.record(args);
  }

  async listSkippedJobs(): Promise<LabeledSkippedJobs[]> {
    const skipped = await this.skippedJobs.list();
    return skipped.map((entry) => ({
      ...entry,
      label: this.jobLabels.labelOf(entry),
    }));
  }

  labelJobs(labels: readonly JobLabel[]): void {
    this.jobLabels.add(labels);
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
            ? "No queue is installed."
            : "The plugin of the chosen queue is not installed. Install it, or choose another queue.",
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

  async getConfigView({ pluginId }: { pluginId: string }): Promise<ConfigView> {
    const plugin = this.registry.getPlugin(pluginId);
    if (!plugin) return { config: {}, storedSecretFields: [] };
    return await readConfigView({
      configService: this.configService,
      id: plugin.id,
      config: plugin.config,
    });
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
        message: "This queue is not installed. Install the plugin that provides it, or choose another queue.",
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
    // 1. Validate plugin exists
    const newPlugin = this.registry.getPlugin(pluginId);
    if (!newPlugin) {
      throw pluginError({
        code: "CSP716",
        message: "This queue is not installed. Install the plugin that provides it, or choose another queue.",
      });
    }

    // 2. Keep the stored secrets the form left blank, then validate the edit
    const config = await validateSubmittedConfig({
      configService: this.configService,
      id: pluginId,
      config: newPlugin.config,
      submitted,
    });

    // 3. Test connection
    this.logger.info("🔍 Testing queue connection...");
    const outcome = await this.probeBackend({
      plugin: newPlugin,
      config,
    });
    if (!outcome.ok) {
      this.logger.error(`❌ Connection test failed: ${outcome.message}`);
      throw new Error(
        `Failed to connect to queue: ${outcome.details ?? outcome.message}`,
      );
    }
    this.logger.info("✅ Connection test successful");

    // 4. Save the choice first: if that fails, nothing has changed. The other
    // pods see the new version and switch like this one.
    const oldPluginId = this.resolveActiveId();
    // Under a cluster-wide lock, so two switches never get the same version
    // and every instance follows the one saved last.
    const version = await this.locks.withXactLock({
      key: "core.queue.switch",
      fn: async () => {
        const stored = await this.settings.find(activePluginPointerSettings);
        const next = Math.max(this.configVersion, stored?.version ?? 0) + 1;
        await this.configService.set({
          id: pluginId,
          config: newPlugin.config,
          data: config,
          complete: true,
        });
        await this.settings.set({
          def: activePluginPointerSettings,
          value: { activePluginId: pluginId, version: next },
        });
        return next;
      },
    });

    // 5. Hand every queue over to the new backend
    const result = await this.switchQueues({
      plugin: newPlugin,
      config,
      version,
    });
    this.logger.info(
      `✅ Queue backend switched: ${oldPluginId} → ${pluginId} (${countLabel({ count: result.migratedRecurringJobs, singular: "schedule" })} and ${countLabel({ count: result.movedJobs, singular: "waiting job" })} moved)`,
    );
    return {
      success: true,
      migratedRecurringJobs: result.migratedRecurringJobs,
      movedJobs: result.movedJobs,
      warnings: result.warnings,
    };
  }

  /**
   * Move every queue of this pod to `plugin` with `config`. Schedules and
   * waiting jobs go along, unless the new configuration points at the storage
   * the old one used.
   */
  private async switchQueues({
    plugin,
    config,
    version,
  }: {
    plugin: QueuePlugin<unknown>;
    config: unknown;
    version: number;
  }): Promise<ReplacedDelegate> {
    this.pointerId = plugin.id;
    this.activeConfig = config;
    this.configVersion = version;
    this.unavailableReason = undefined;
    this.startFailure = undefined;
    this.pointerLoaded = true;
    this.backendReady = true;

    const total: ReplacedDelegate = {
      migratedRecurringJobs: 0,
      movedJobs: 0,
      warnings: [],
    };
    for (const [name, proxy] of this.queueProxies) {
      try {
        const result = await this.moveQueue({ plugin, config, name, proxy });
        total.migratedRecurringJobs += result.migratedRecurringJobs;
        total.movedJobs += result.movedJobs;
        total.warnings.push(...result.warnings);
      } catch (error) {
        this.markStartFailed({
          reason: `Queue '${name}' could not be started: ${extractErrorMessage(error)}`,
        });
        total.warnings.push(
          `"${this.jobLabels.labelOf({ queue: name })}" could not be moved to the new queue: ${extractErrorMessage(error)}`,
        );
      }
    }
    // Many schedules can share one name (one per health check): say it once.
    return { ...total, warnings: [...new Set(total.warnings)] };
  }

  async getAggregatedStats(): Promise<QueueStats> {
    const perQueue = await Promise.all(
      [...this.queueProxies.values()].flatMap(
        (proxy) => proxy.getDelegate()?.getStats() ?? [],
      ),
    );
    const sum = (field: Exclude<keyof QueueStats, "scope">) =>
      perQueue.reduce((total, stats) => total + stats[field], 0);
    return {
      pending: sum("pending"),
      delayed: sum("delayed"),
      processing: sum("processing"),
      completed: sum("completed"),
      failed: sum("failed"),
      consumerGroups: sum("consumerGroups"),
      // The narrowest scope wins: if any queue reports `instance`, the
      // aggregate cannot claim cluster-wide accuracy.
      scope:
        perQueue.length > 0 && perQueue.every((stats) => stats.scope === "cluster")
          ? "cluster"
          : "instance",
    };
  }

  /**
   * Aggregate `listJobs` across every queue proxy. For deployments with a
   * single queue (the common case) this is a straight pass-through; with
   * multiple queues we over-fetch [0, offset+limit) per queue, merge-sort
   * by the same key the per-queue impls use, then slice the requested
   * window. Sort key:
   *  - completed/failed → finishedAt desc (most-recent first)
   *  - active           → startedAt asc (oldest still-running first)
   *  - scheduled        → nextRunAt asc (what runs next first)
   *  - waiting/delayed  → enqueuedAt asc (FIFO)
   */
  async listJobs(opts: ListJobsOptions): Promise<ListLabeledJobsResult> {
    const limit = Math.max(0, opts.limit);
    const offset = Math.max(0, opts.offset);
    if (limit === 0) {
      return { items: [], total: 0, hasMore: false };
    }

    const fetchUpTo = offset + limit;
    const merged: JobSummary[] = [];
    let totalSum = 0;
    let totalIsNull = false;

    const parts = await Promise.all(
      [...this.queueProxies.values()].flatMap(
        (proxy) =>
          proxy.getDelegate()?.listJobs({
            state: opts.state,
            offset: 0,
            limit: fetchUpTo,
          }) ?? [],
      ),
    );
    for (const part of parts) {
      merged.push(...part.items);
      if (part.total === null) totalIsNull = true;
      else totalSum += part.total;
    }

    const sortKey = (j: JobSummary): number => {
      if (opts.state === "completed" || opts.state === "failed") {
        return -(j.finishedAt?.getTime() ?? 0);
      }
      if (opts.state === "active") {
        return j.startedAt?.getTime() ?? 0;
      }
      if (opts.state === "scheduled") {
        return j.nextRunAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
      }
      return j.enqueuedAt.getTime();
    };
    merged.sort((a, b) => sortKey(a) - sortKey(b));

    const page = merged.slice(offset, offset + limit);
    const labels = await this.jobLabels.describe({
      jobs: page.map((job) => ({ ...job, queue: job.name })),
      onError: ({ label, error }) =>
        this.logger.warn(
          `The schedules of "${label}" could not be named: ${extractErrorMessage(error)}`,
        ),
    });
    const items = page.map((job, index) => ({ ...job, label: labels[index]! }));
    const total = totalIsNull ? null : totalSum;
    const hasMore =
      total === null
        ? merged.length > offset + items.length
        : offset + items.length < total;

    return { items, total, hasMore };
  }

  async listAllRecurringJobs(): Promise<RecurringJobInfo[]> {
    const jobs: RecurringJobInfo[] = [];
    for (const [queueName, proxy] of this.queueProxies) {
      const delegate = proxy.getDelegate();
      if (!delegate) continue;
      for (const jobId of await delegate.listRecurringJobs()) {
        const details = await delegate.getRecurringJobDetails({ jobId });
        if (!details) continue;
        const { nextRunAt } = details;
        jobs.push(
          details.cronPattern === undefined
            ? {
                queueName,
                jobId,
                nextRunAt,
                intervalSeconds: details.intervalSeconds,
              }
            : { queueName, jobId, nextRunAt, cronPattern: details.cronPattern },
        );
      }
    }
    return jobs;
  }

  startPolling(intervalMs: number = 5000): void {
    if (this.pollingInterval) {
      return; // Already polling
    }

    this.logger.debug(`Starting queue config polling every ${intervalMs}ms`);

    let reloading = false;
    this.pollingInterval = setInterval(async () => {
      // Moving the jobs of a queue can take longer than the interval.
      if (reloading) return;
      reloading = true;
      try {
        await this.pollOnce();
      } finally {
        reloading = false;
      }
    }, intervalMs);
  }

  /** One poll step (the interval body; exposed for tests). */
  async pollOnce(): Promise<void> {
    try {
      const pointer = await this.settings.find(activePluginPointerSettings);
      if (
        pointer &&
        (pointer.version !== this.configVersion ||
          pointer.activePluginId !== this.pointerId)
      ) {
        this.logger.info(
          `🔄 Queue configuration changed (v${this.configVersion} → v${pointer.version}), reloading...`,
        );
        await this.reloadConfiguration(pointer);
      } else if (this.startFailure !== undefined) {
        await this.startActiveBackend();
      }
    } catch (error) {
      this.logger.error("Error polling queue config", error);
    }
  }

  /**
   * Restore the schedules of a backend that lost its data. A timer of the
   * process and not a job: a job would be lost with the rest.
   */
  startScheduleWatch(intervalMs: number = 60_000): void {
    if (this.scheduleWatch) return;
    let watching = false;
    this.scheduleWatch = setInterval(async () => {
      if (watching) return;
      watching = true;
      try {
        await this.watchSchedules();
      } finally {
        watching = false;
      }
    }, intervalMs);
  }

  private async watchSchedules(): Promise<void> {
    for (const [name, proxy] of this.queueProxies) {
      try {
        const restored = await proxy.watchSchedules();
        this.failedScheduleChecks.delete(name);
        if (restored === 0) continue;
        this.logger.error(
          `The queue storage lost its data. Queue '${name}': ${countLabel({ count: restored, singular: "schedule" })} created again. Jobs that waited there are lost: check that the storage keeps its data when it restarts.`,
        );
      } catch (error) {
        // Tried again. One failure is a short interruption; the second in a row
        // is said once, because lost schedules are not restored meanwhile.
        const failures = (this.failedScheduleChecks.get(name) ?? 0) + 1;
        this.failedScheduleChecks.set(name, failures);
        const message = `Could not check the schedules of queue '${name}': ${extractErrorMessage(error)}`;
        if (failures === 2) this.logger.warn(message);
        else this.logger.debug(message);
      }
    }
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

    const { warnings } = await this.switchQueues({
      plugin,
      config,
      version: pointer.version,
    });
    this.logger.info(
      `✅ Queue configuration reloaded: plugin=${plugin.id}${warnings.length > 0 ? `, with ${countLabel({ count: warnings.length, singular: "problem" })}` : ""}`,
    );
  }

  async shutdown(): Promise<void> {
    this.unsubscribeRegistry();
    // Stop polling
    if (this.pollingInterval) {
      clearInterval(this.pollingInterval);
      this.pollingInterval = undefined;
    }

    clearInterval(this.scheduleWatch);
    this.scheduleWatch = undefined;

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

    await this.skippedJobs.flush();

    this.logger.info("✅ All queues shut down");
  }
}
