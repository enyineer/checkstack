/**
 * `@checkstack/satellite-common/host`: what only the platform's own packages use.
 * It can change in any release, so a plugin must not import from it.
 */
export {
  RECONNECT_BASE_MS,
  RECONNECT_MAX_MS,
  RESULT_BUFFER_CAPACITY,
  TELEMETRY_ACK_TIMEOUT_MS,
  TELEMETRY_BATCH_MAX_BYTES,
  TELEMETRY_BATCH_MAX_ITEMS,
  TELEMETRY_MAX_INFLIGHT,
  TELEMETRY_PUMP_INTERVAL_MS,
} from "./constants";
