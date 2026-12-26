import {
  getPlatformMeter,
  type MetricCounter as Counter,
} from "@checkstack/backend-api";

let enqueued: Counter | undefined;
/** Jobs enqueued. Attribute: `queue`. */
export function queueEnqueuedCounter(): Counter {
  enqueued ??= getPlatformMeter().createCounter({
    name: "checkstack.queue.enqueued",
    description: "Jobs enqueued into an in-memory queue.",
    unit: "{job}",
  });
  return enqueued;
}

let processed: Counter | undefined;
/** Jobs processed. Attributes: `queue`, `status` (completed/failed). */
export function queueProcessedCounter(): Counter {
  processed ??= getPlatformMeter().createCounter({
    name: "checkstack.queue.processed",
    description: "Jobs processed by an in-memory queue consumer.",
    unit: "{job}",
  });
  return processed;
}
