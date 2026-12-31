import { describe, expect, it } from "bun:test";
import { resolveJobNames, type WorkerSpec } from "@checkstack/backend-api";
import { DELAY_QUEUE_NAME, STEP_RETRY_QUEUE_NAME, WAIT_TIMEOUT_QUEUE_NAME } from "./dispatch/engine";
import { QUEUE_DRAIN_QUEUE_NAME } from "./dispatch/run-queue";
import { DWELL_QUEUE_NAME } from "./dispatch/dwell";
import { DISPATCH_QUEUE_NAME } from "./dispatch/stage2-dispatch";
import {
  delayResumeWorker,
  stepRetryWorker, queuedRunStartWorker,
  dispatchRunWorker,
  dwellFireWorker,
  waitTimeoutWorker,
} from "./jobs";

// The engine enqueues by queue-name constant while the workers consume by the
// names pinned in `jobs.ts`: the two must be the same queue.
describe("dispatch workers consume the queues the engine enqueues on", () => {
  const cases: Array<{ worker: WorkerSpec; queue: string }> = [
    { worker: delayResumeWorker, queue: DELAY_QUEUE_NAME },
    { worker: stepRetryWorker, queue: STEP_RETRY_QUEUE_NAME },
    { worker: queuedRunStartWorker, queue: QUEUE_DRAIN_QUEUE_NAME },
    { worker: dwellFireWorker, queue: DWELL_QUEUE_NAME },
    { worker: waitTimeoutWorker, queue: WAIT_TIMEOUT_QUEUE_NAME },
    { worker: dispatchRunWorker, queue: DISPATCH_QUEUE_NAME },
  ];
  for (const { worker, queue } of cases) {
    it(`${worker.id} -> ${queue}`, () => {
      expect(
        resolveJobNames({
          pluginId: "automation",
          id: worker.id,
          names: worker.names,
        }).queue,
      ).toBe(queue);
    });
  }
});
