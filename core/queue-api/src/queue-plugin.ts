import type {
  Queue,
  QueueStats,
  RecurringSchedule,
  ListJobsOptions,
  ListJobsResult,
} from "./queue";
import type { Logger, RegistryDefinition } from "@checkstack/common";

/**
 * A queue backend. `config` is the backend's stored config (schema, version,
 * migrations); the active backend's config is stored under its `id`.
 */
export interface QueuePlugin<Config = unknown>
  extends RegistryDefinition<Config> {
  createQueue<T>(name: string, config: Config, logger: Logger): Queue<T>;
}

/**
 * Result of switching queue backends
 */
export interface SwitchResult {
  success: boolean;
  migratedRecurringJobs: number;
  warnings: string[];
}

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
 * - Handles graceful migration of recurring jobs when switching backends
 */
export interface QueueManager {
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
   * Switch to a different queue backend with job migration.
   *
   * @throws Error if connection test fails
   * @throws Error if migration fails
   */
  setActiveBackend(pluginId: string, config: unknown): Promise<SwitchResult>;

  /**
   * Get total number of in-flight jobs across all queues.
   * Used to warn users before switching backends.
   */
  getInFlightJobCount(): Promise<number>;

  /**
   * Get aggregated statistics across all queues.
   * Used for monitoring and lag detection.
   */
  getAggregatedStats(): Promise<QueueStats>;

  /**
   * Aggregate {@link Queue.listJobs} across all queues, sorted into a single
   * paginated list. Used by the Infrastructure runtime panel.
   */
  listJobs(opts: ListJobsOptions): Promise<ListJobsResult>;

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
