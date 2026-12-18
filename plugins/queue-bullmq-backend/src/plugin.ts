import type {
  CreateQueueArgs,
  Queue,
  QueueCapabilities,
  QueuePlugin,
} from "@checkstack/queue-api";
import {
  configString,
  configNumber,
  secret,
  Versioned,
} from "@checkstack/backend-api";
import { z } from "zod";
import { BullMQQueue } from "./bullmq-queue";
import { composeEffectiveKeyPrefix } from "./key-prefix";

const configSchema = z.object({
  host: z
    .string()
    .min(1)
    .max(253)
    .default("localhost")
    .describe("Redis host"),
  port: z
    .number()
    .int()
    .min(1).max(65_535).default(6379).describe("Redis port"),
  password: secret()
    .max(4096)
    .describe("Redis password (optional)")
    .optional(),
  db: configNumber({})
    .int()
    .min(0)
    .max(255)
    .default(0)
    .describe("Redis database number"),
  keyPrefix: configString({})
    .max(128)
    .default("checkstack:")
    .describe("Key prefix for queue names"),
  concurrency: configNumber({})
    .int()
    .min(1)
    .max(100)
    .default(10)
    .describe("Maximum number of concurrent jobs to process"),
});

export type BullMQConfig = z.infer<typeof configSchema>;

export class BullMQPlugin implements QueuePlugin<BullMQConfig> {
  // The persisted active-backend id: never rename.
  id = "bullmq";
  label = "BullMQ (Redis)";
  description =
    "Production-grade distributed queue with Redis backend supporting multi-instance deployments";
  icon = "Database" as const;
  capabilities: QueueCapabilities = {
    distributed: true,
    persistent: true,
    recurring: true,
    delay: true,
    priority: true,
  };
  config = new Versioned({ version: 1, schema: configSchema });

  /**
   * The instance namespace this backend runs as (empty for the default
   * instance). Folded into every queue's redis key prefix so a secondary
   * instance sharing the same redis cannot collide with the default instance.
   */
  constructor(private readonly options: { namespace: string } = { namespace: "" }) {}

  createQueue<T>({ name, config }: CreateQueueArgs<BullMQConfig>): Queue<T> {
    // Note: BullMQ has its own logging via Redis events
    const keyPrefix = composeEffectiveKeyPrefix({
      keyPrefix: config.keyPrefix,
      namespace: this.options.namespace,
    });
    return new BullMQQueue<T>(name, { ...config, keyPrefix });
  }
}
