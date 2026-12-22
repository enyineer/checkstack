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
import { QueueHousekeeping } from "./housekeeping";
import { RedisConnectionPool } from "./redis-connections";
import { DEFAULT_TIMINGS, type BullMQTimings } from "./timings";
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

  private readonly pool = new RedisConnectionPool();
  /** One per Redis database and key prefix this process uses. */
  private readonly housekeepers = new Map<string, QueueHousekeeping>();

  /**
   * `namespace` is the instance namespace this backend runs as (empty for the
   * default instance). Folded into every queue's redis key prefix so a secondary
   * instance sharing the same redis cannot collide with the default instance.
   * `timings` shortens the internal intervals in tests.
   */
  constructor(
    private readonly options: {
      namespace: string;
      timings?: Partial<BullMQTimings>;
    } = { namespace: "" },
  ) {}

  storageKey({ config }: { config: BullMQConfig }): string {
    return JSON.stringify([
      config.host,
      config.port,
      config.db,
      composeEffectiveKeyPrefix({
        keyPrefix: config.keyPrefix,
        namespace: this.options.namespace,
      }),
    ]);
  }

  createQueue<T>({
    name,
    config: storedConfig,
    logger,
  }: CreateQueueArgs<BullMQConfig>): Queue<T> {
    const timings = { ...DEFAULT_TIMINGS, ...this.options.timings };
    const config = {
      ...storedConfig,
      keyPrefix: composeEffectiveKeyPrefix({
        keyPrefix: storedConfig.keyPrefix,
        namespace: this.options.namespace,
      }),
    };
    const key = this.storageKey({ config: storedConfig });
    let housekeeping = this.housekeepers.get(key);
    if (!housekeeping) {
      housekeeping = new QueueHousekeeping({
        config,
        logger,
        pool: this.pool,
        timings,
      });
      this.housekeepers.set(key, housekeeping);
    }
    const housekeeper = housekeeping;
    housekeeper.opened({ name });
    return new BullMQQueue<T>({
      name,
      config,
      logger,
      pool: this.pool,
      timings,
      onStopped: async () => {
        if (!housekeeper.closed({ name })) return;
        if (this.housekeepers.get(key) === housekeeper) {
          this.housekeepers.delete(key);
        }
        await housekeeper.stop();
      },
    });
  }
}
