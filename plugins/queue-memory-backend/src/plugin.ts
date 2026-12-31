import type {
  CreateQueueArgs,
  Queue,
  QueueCapabilities,
  QueuePlugin,
} from "@checkstack/queue-api";
import { z } from "zod";
import { field, Versioned } from "@checkstack/common";
import { InMemoryQueue } from "./memory-queue";

const configSchema = z.object({
  concurrency: field
    .ui(z.number().int().min(1).max(100), {
      label: "Jobs at the same time",
      description: "How many jobs this server runs at once.",
    })
    .default(10),
  maxQueueSize: field
    .ui(z.number().int().min(1).max(10_000_000), {
      label: "Most jobs that can wait",
      description: "New jobs are refused when this many already wait.",
      advanced: true,
    })
    .default(10_000),
  /**
   * Multiplier for all delays (retry backoff, startDelay).
   * Default is 1 (normal). Set to 0.01 in tests for 100x faster delays.
   */
  delayMultiplier: field
    .number({
      label: "Delay scale",
      description:
        "Shortens every retry and start delay. Leave it at 1 unless you are running tests.",
      min: 0,
      max: 1,
      advanced: true,
    })
    .default(1),
  /**
   * Interval in milliseconds for the heartbeat that checks for ready jobs.
   * This ensures jobs are processed even if setTimeout fails (e.g., after system sleep).
   * Set to 0 to disable.
   */
  heartbeatIntervalMs: field
    .duration({
      label: "Look for due jobs every",
      description:
        "A safety check for jobs whose time has come. 0 turns it off.",
      advanced: true,
      storedAs: "ms",
      presets: ["1s", "5s", "30s", "1m"],
      max: "1h",
    })
    .default(5000),
});

export type InMemoryQueueConfig = z.infer<typeof configSchema>;

export class InMemoryQueuePlugin implements QueuePlugin<InMemoryQueueConfig> {
  // The persisted active-backend id: never rename.
  id = "memory";
  label = "In-memory queue";
  description =
    "Jobs wait in the memory of the server. Needs no setup. Waiting jobs are lost when the server restarts.";
  icon = "MemoryStick" as const;
  /** The backend the platform starts with before anything is configured. */
  isDefault = true;
  capabilities: QueueCapabilities = {
    distributed: false,
    persistent: false,
    recurring: true,
    delay: true,
    priority: true,
  };
  config = new Versioned({ version: 1, schema: configSchema });

  createQueue<T>({
    name,
    config,
    logger,
  }: CreateQueueArgs<InMemoryQueueConfig>): Queue<T> {
    return new InMemoryQueue<T>(name, config, logger);
  }
}
