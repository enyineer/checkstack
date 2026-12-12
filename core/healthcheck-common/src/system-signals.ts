import type { SystemHealthStatusResponse } from "./rpc-contract";

/**
 * Stable source id for every health-derived triage issue, shared by the
 * backend triage source and anything that matches on it.
 */
export const HEALTHCHECK_SIGNAL_SOURCE_ID = "healthcheck";

/**
 * Per-system evaluated health status, keyed by systemId. This is the exact shape
 * the bulk RPC (`getBulkSystemHealthStatus`) returns under `statuses`, so the
 * backend (direct service call) and RPC consumers share one type.
 */
export type HealthcheckSignalStatuses = Record<
  string,
  SystemHealthStatusResponse
>;
