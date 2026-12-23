import type {
  Queue,
  QueueStats,
  RecurringSchedule,
  ListJobsOptions,
  ListJobsResult,
  JobSummary,
} from "./queue";
import type { JobLabel } from "./job-labels";
import type {
  ConnectionTestResult,
  Logger,
  RegistryDefinition,
} from "@checkstack/common";

/**
 * What a queue backend declares about itself. The platform and the settings UI
 * decide behaviour (the "single instance only" warning, what a switch loses)
 * from these flags and NEVER from the backend's id.
 */
export type QueueCapabilities = {
  /**
   * Jobs and consumer groups are shared by every replica of the deployment
   * (BullMQ on Redis). `false` means each pod has its own queue: safe for one
   * instance only.
   */
  distributed: boolean;
  /** Pending jobs survive a restart of the process or the backend. */
  persistent: boolean;
  /** `scheduleRecurring` (interval and cron) is honoured. */
  recurring: boolean;
  /** `startDelay` holds a job back until the delay expired. */
  delay: boolean;
  /** `priority` orders jobs. */
  priority: boolean;
};

/**
 * The inputs of {@link QueuePlugin.createQueue}.
 */
export interface CreateQueueArgs<Config> {
  /** The queue's name (one backend instance serves many named queues). */
  name: string;
  /** The backend's validated stored config. */
  config: Config;
  logger: Logger;
}

/**
 * A queue backend. `config` is the backend's stored config (schema, version,
 * migrations); the active backend's config is stored under its `id`.
 *
 * A backend registers with `queueBackendExtensionPoint` from an `init` that
 * declares `contributes: [queueBackendExtensionPoint]`; the host refuses the
 * contribution otherwise (the queue manager must see the backends before any
 * consumer starts).
 */
export interface QueuePlugin<Config = unknown>
  extends RegistryDefinition<Config, QueueCapabilities> {
  /** Required: the platform decides from these flags, never from the id. */
  capabilities: QueueCapabilities;
  /**
   * `true` on the backend the platform starts with when nothing is stored yet
   * (the in-process one). At most one registered backend may declare it.
   */
  isDefault?: boolean;
  /**
   * Names the storage a config points at. When an administrator saves a new
   * config, the platform moves the waiting jobs only if this value changes.
   * Leave it out when every queue object has its own storage (in memory).
   */
  storageKey?(args: { config: Config }): string;
  createQueue<T>(args: CreateQueueArgs<Config>): Queue<T>;
}

/**
 * Result of switching queue backends
 */
export interface SwitchResult {
  success: boolean;
  migratedRecurringJobs: number;
  /** Waiting, delayed and retried jobs taken over by the new backend. */
  movedJobs: number;
  warnings: string[];
}

/**
 * Where the active queue backend stands.
 *
 * - `"active"`: its plugin is installed and its queues run.
 * - `"unavailable"`: the stored active backend's plugin is not installed (never
 *   was, or was uninstalled). Queues are stopped and enqueueing fails loudly
 *   until a backend is installed or another one is activated.
 */
export type QueueActiveState =
  | { status: "active"; pluginId: string }
  | { status: "unavailable"; pluginId: string; reason: string };

/**
 * Info about a recurring job across all queues
 */
export type RecurringJobInfo = {
  queueName: string;
  jobId: string;
  nextRunAt?: Date;
} & RecurringSchedule;

/**
 * QueueManager handles queue creation, backend switching, and multi-instance coordination.
 *
 * Key features:
 * - Returns stable QueueProxy instances that survive backend switches
 * - Polls config for changes to support multi-instance coordination
 * - Hands schedules and waiting jobs over when switching backends
 */
/** Jobs that were not run because they had become too old, per consumer. */
export interface SkippedJobs {
  queue: string;
  consumerGroup: string;
  count: number;
  /** When the oldest of them was due. */
  oldestDueAt: Date;
  lastSkippedAt: Date;
}

/** What was skipped, with the readable name of the job. */
export type LabeledSkippedJobs = SkippedJobs & { label: string };

/** A listed job with its readable name, see `JobLabels`. */
export type LabeledJobSummary = JobSummary & { label: string };

export interface ListLabeledJobsResult extends Omit<ListJobsResult, "items"> {
  items: LabeledJobSummary[];
}

export interface QueueManager {
  /**
   * Count a job its consumer did not run because it was too old. Logged and
   * stored in batches, for the whole cluster.
   */
  recordSkippedJob(args: {
    queue: string;
    consumerGroup: string;
    dueAt: Date;
  }): void;

  /** What was skipped in the last seven days, on every instance. */
  listSkippedJobs(): Promise<LabeledSkippedJobs[]>;

  /**
   * Tell the manager how the jobs of this process are called. Called by
   * `env.registerJob`, `env.registerWorker` and the event bus; a plugin never
   * calls it itself.
   */
  labelJobs(labels: readonly JobLabel[]): void;

  /**
   * Get or create a queue proxy.
   * Returns a stable reference that survives backend switches.
   * Subscriptions are automatically re-applied when backend changes.
   *
   * `T` is the transport's type only: a queue backend stores JSON and cannot
   * check it, and jobs outlive the release that enqueued them. A consumer
   * must parse what it is handed - `env.registerWorker` does so with the
   * worker's `payload` schema, the event bus with the hook's `payload`.
   * Producers should name the type inferred from that same schema.
   */
  getQueue<T>(name: string): Queue<T>;

  /**
   * Get the currently active queue plugin ID
   */
  getActivePlugin(): string;

  /** Every queue backend registered on this instance. */
  getPlugins(): QueuePlugin<unknown>[];

  /** One registered queue backend by its id. */
  getPlugin(id: string): QueuePlugin<unknown> | undefined;

  /**
   * Get the currently active queue plugin configuration
   */
  getActiveConfig(): unknown;

  /**
   * The stored configuration of a backend for a settings form: without its
   * secrets, plus the ones that hold a value (dotted paths). Empty when none was
   * saved. A secret left blank in {@link setActiveBackend} or
   * {@link testBackend} keeps the stored one.
   */
  getConfigView(args: { pluginId: string }): Promise<{
    config: Record<string, unknown>;
    storedSecretFields: string[];
  }>;

  /**
   * Switch to a different queue backend, or save a new configuration of the
   * active one. Running jobs finish first; schedules, waiting, delayed and
   * retried jobs move to the new backend, and the other pods follow within
   * seconds. What could not be moved is reported in `warnings`.
   *
   * @throws Error if connection test fails
   * @throws Error if the choice cannot be saved (nothing changed then)
   */
  setActiveBackend(args: {
    pluginId: string;
    config: unknown;
  }): Promise<SwitchResult>;

  /**
   * Test a backend's connection with a candidate config WITHOUT activating it.
   * Always answers with a result (a failure is `ok: false`).
   */
  testBackend(args: {
    pluginId: string;
    config: unknown;
  }): Promise<ConnectionTestResult>;

  /**
   * Whether the active backend's plugin is registered. `false` after its plugin
   * was uninstalled: the manager reports it instead of silently serving a
   * backend whose code is gone.
   */
  getActiveState(): QueueActiveState;

  /**
   * Get aggregated statistics across all queues.
   * Used for monitoring and lag detection.
   */
  getAggregatedStats(): Promise<QueueStats>;

  /**
   * Aggregate {@link Queue.listJobs} across all queues, sorted into a single
   * paginated list, each job with its readable name. Used by the
   * Infrastructure runtime panel.
   */
  listJobs(opts: ListJobsOptions): Promise<ListLabeledJobsResult>;

  /**
   * List all recurring jobs across all queues.
   * Used for migration preview.
   */
  listAllRecurringJobs(): Promise<RecurringJobInfo[]>;

  /**
   * Start polling for configuration changes.
   * Required for multi-instance coordination.
   * @param intervalMs - Polling interval in milliseconds (default: 5000)
   */
  startPolling(intervalMs?: number): void;

  /**
   * Stop polling and gracefully shutdown all queues.
   */
  shutdown(): Promise<void>;
}
