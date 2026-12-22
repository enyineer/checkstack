import {
  Worker,
  type BackendFactory,
  type Processor,
  type RedisQueueBackend,
  type WorkerOptions,
} from "bullmq";
import type { Logger } from "@checkstack/common";
import { SECOND } from "./timings";

/** How long BullMQ may take to close a worker that runs nothing any more. */
const CLOSE_GRACE_MS = 5 * SECOND;
const CLOSE_POLL_MS = 50;

/**
 * A BullMQ worker that can always be closed.
 *
 * `Worker.close()` waits for its blocking connection to end, and that never
 * happens when Redis is unreachable at that moment, so a platform could not
 * shut down during a Redis outage. This one waits for the running handlers for
 * as long as they need, and then for BullMQ only for a moment.
 */
export class TrackedWorker {
  readonly worker: Worker;
  private readonly logger: Logger;
  private running = 0;

  constructor({
    name,
    process,
    options,
    backend,
    logger,
  }: {
    name: string;
    process: Processor<unknown, void>;
    options: WorkerOptions;
    /** `RedisConnections.workerBackend`. */
    backend: BackendFactory<RedisQueueBackend>;
    logger: Logger;
  }) {
    this.logger = logger;
    this.worker = new Worker<unknown, void>(
      name,
      async (job, token) => {
        this.running++;
        try {
          await process(job, token);
        } finally {
          this.running--;
        }
      },
      options,
      backend,
    );
    // Connection problems are reported once per connection, by the pool.
    this.worker.on("error", (error) =>
      logger.debug(`Queue '${name}': ${error.message}`),
    );
  }

  async close(): Promise<void> {
    let closed = false;
    const closing = this.worker
      .close()
      .catch((error: unknown) => {
        this.logger.debug(`Closing a queue worker failed: ${String(error)}`);
      })
      .finally(() => {
        closed = true;
      });
    let idleSince = Date.now();
    for (;;) {
      await Promise.race([
        closing,
        new Promise((resolve) => setTimeout(resolve, CLOSE_POLL_MS)),
      ]);
      if (closed) return;
      if (this.running > 0) idleSince = Date.now();
      if (Date.now() - idleSince > CLOSE_GRACE_MS) {
        this.logger.warn(
          `Queue '${this.worker.name}': gave up waiting for Redis while closing a worker.`,
        );
        return;
      }
    }
  }
}
