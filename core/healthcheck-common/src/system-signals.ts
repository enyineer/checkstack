import type { SystemHealthStatusResponse } from "./rpc-contract";

/**
 * Per-system evaluated health status, keyed by systemId. This is the exact shape
 * the bulk RPC (`getBulkSystemHealthStatus`) returns under `statuses`, so the
 * backend (direct service call) and RPC consumers share one type.
 */
export type HealthcheckSignalStatuses = Record<
  string,
  SystemHealthStatusResponse
>;
