import { AsyncLocalStorage } from "node:async_hooks";
import { CORRELATION_ID_HEADER, sharedState } from "@checkstack/common";

/** The id of the request that runs; one value for every copy of this package. */
const current = sharedState({
  key: "backend-api.correlationContext",
  create: () => new AsyncLocalStorage<string>(),
});

/** Run `run` (and everything it awaits) as part of one correlated request. */
export function withCorrelationId<T>({
  correlationId,
  run,
}: {
  correlationId: string;
  run: () => T;
}): T {
  return current.run(correlationId, run);
}

/**
 * The header a call to another plugin of this instance carries, so its log lines
 * share the id of the request that caused it. Empty outside a request (a job, a
 * hook): the called procedure then starts an id of its own.
 */
export function correlationHeaders(): Record<string, string> {
  const correlationId = current.getStore();
  return correlationId === undefined
    ? {}
    : { [CORRELATION_ID_HEADER]: correlationId };
}
