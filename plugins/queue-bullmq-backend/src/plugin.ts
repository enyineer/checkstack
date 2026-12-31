import type {
  CreateQueueArgs,
  Queue,
  QueueCapabilities,
  QueuePlugin,
} from "@checkstack/queue-api";
import { configNumber, field, secret, Versioned } from "@checkstack/common";
import { z } from "zod";
import { BullMQQueue } from "./bullmq-queue";
import { QueueHousekeeping } from "./housekeeping";
import { RedisConnectionPool } from "./redis-connections";
import { DEFAULT_TIMINGS, type BullMQTimings } from "./timings";
import { composeEffectiveKeyPrefix } from "./key-prefix";

const configSchema = z.object({
  host: field
    .text({
      label: "Host",
      description: "The name or address of the Redis server.",
      destination: true,
    })
    .min(1)
    .max(253)
    .default("localhost"),
  port: field
    .ui(configNumber({ "x-destination": true }).int().min(1).max(65_535), {
      label: "Port",
      description: "Usually 6379.",
    })
    .default(6379),
  password: secret()
    .max(4096)
    .describe("Leave empty when Redis needs no password.")
    .optional(),
  db: field
    .ui(z.number().int().min(0).max(255), {
      label: "Database number",
      description: "Usually 0.",
      advanced: true,
    })
    .default(0),
  keyPrefix: field
    .ui(z.string().max(128), {
      label: "Key prefix",
      description:
        "Put before every name in Redis. Change it when two installations share one Redis.",
      advanced: true,
    })
    .default("checkstack:"),
  concurrency: field
    .ui(z.number().int().min(1).max(100), {
      label: "Jobs at the same time",
      description: "How many jobs each server runs at once.",
    })
    .default(10),
});

export type BullMQConfig = z.infer<typeof configSchema>;

export class BullMQPlugin implements QueuePlugin<BullMQConfig> {
  // The persisted active-backend id: never rename.
  id = "bullmq";
  label = "BullMQ (Redis)";
  description =
    "Jobs wait in Redis. They survive a restart, and all servers share them.";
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
