import type {
  CreateQueueArgs,
  Queue,
  QueueCapabilities,
  QueuePlugin,
} from "@checkstack/queue-api";
import { z } from "zod";
import { Versioned } from "@checkstack/backend-api";
import { field } from "@checkstack/common";
import { InMemoryQueue } from "./memory-queue";

const configSchema = z.object({
  concurrency: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(10)
    .describe("Maximum number of concurrent jobs to process"),
  maxQueueSize: z
    .number()
    .int()
    .min(1)
    .max(10_000_000)
    .default(10_000)
    .describe("Maximum number of jobs that can be queued"),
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
      label: "Heartbeat interval",
      description:
        "How often the queue checks for jobs that are ready to run. Set to 0 to turn the check off.",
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
    "Simple in-memory queue for development and single-instance deployments";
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
