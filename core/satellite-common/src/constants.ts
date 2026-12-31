/**
 * The version of the satellite WebSocket protocol this build speaks. Bumped
 * ONLY for a change older peers cannot ignore (every additive, optional field
 * keeps the version). Both sides announce theirs (`authenticate.protocolVersion`,
 * `authenticated.protocolVersion`); a peer that omits it is a pre-versioning
 * build and counts as {@link SATELLITE_PROTOCOL_BASELINE}. The core and the
 * agent are deployed independently, so each tolerates a lower or higher peer
 * version for the optional fields and refuses nothing silently.
 */
export const SATELLITE_PROTOCOL_VERSION = 1;

/** The protocol version of a peer that announces none. */
export const SATELLITE_PROTOCOL_BASELINE = 1;

/**
 * How often satellites send heartbeats to the core (in milliseconds).
 */
export const HEARTBEAT_INTERVAL_MS = 15_000;

/**
 * How long the core waits before considering a satellite offline (in milliseconds).
 * Set to 3× the heartbeat interval to tolerate brief network hiccups.
 */
export const OFFLINE_THRESHOLD_MS = 45_000;

/**
 * How many health check results the satellite keeps in memory until the core
 * confirmed them. The oldest are dropped when there are more.
 */
export const RESULT_BUFFER_CAPACITY = 1000;

/** The same limit in bytes: a result can carry a whole response or screenshot. */
export const RESULT_BUFFER_MAX_BYTES = 64 * 1024 * 1024;

/** How long the satellite waits for a `result_ack` before it sends again. */
export const RESULT_ACK_TIMEOUT_MS = 30_000;

/** How many results may wait for their `result_ack` at the same time. */
export const RESULT_MAX_INFLIGHT = 50;

/** How often one result is sent before the satellite gives it up. */
export const RESULT_MAX_ATTEMPTS = 8;

/**
 * How long a connection attempt may take from opening the socket until the
 * core answered `authenticated`. After that the satellite starts over.
 */
export const HANDSHAKE_TIMEOUT_MS = 30_000;

/**
 * The most a single message to the core may weigh. The server closes the
 * connection on a frame above 16 MB, and with it everything in flight.
 */
export const MAX_FRAME_BYTES = 15 * 1024 * 1024;

/**
 * Base delay for reconnection backoff (in milliseconds).
 * Actual delay uses exponential backoff with jitter.
 */
export const RECONNECT_BASE_MS = 1000;

/**
 * Maximum delay between reconnection attempts (in milliseconds).
 */
export const RECONNECT_MAX_MS = 30_000;

// =============================================================================
// TELEMETRY FLOW CONTROL (satellite -> core telemetry_batch channel)
//
// These bound the ADDITIVE telemetry path (log/metric forwarding + satellite
// scraping) and are entirely separate from the health-result path. The agent runs a credit window (at most TELEMETRY_MAX_INFLIGHT
// unacked batches), chunks each batch under the item AND byte caps (both far
// under Bun's ~16MB frame cap), and resends by batchId until acked; the core
// dedupes per connection on batchId and enforces a per-connection byte budget.
// =============================================================================

/**
 * Maximum number of unacked telemetry batches a satellite may have in flight at
 * once (the agent's credit window). Bounds memory the agent holds for resend and
 * the concurrency the core must dedupe/route per connection.
 */
export const TELEMETRY_MAX_INFLIGHT = 4;

/** Maximum number of items a single telemetry batch may carry. */
export const TELEMETRY_BATCH_MAX_ITEMS = 2000;

/**
 * The size (bytes) a telemetry batch aims for, by estimate. The real size is
 * checked before sending (see {@link MAX_FRAME_BYTES}).
 */
export const TELEMETRY_BATCH_MAX_BYTES = 1_000_000;

/**
 * Size of the per-connection batchId dedupe window the CORE keeps. A resent
 * batch whose id is still remembered is deduped and re-acked with the remembered
 * counts. The window need only cover the in-flight set plus recent history, so a
 * small multiple of {@link TELEMETRY_MAX_INFLIGHT} is ample.
 */
export const TELEMETRY_DEDUPE_WINDOW = 256;

/**
 * Per-connection telemetry ingress budget (bytes per minute) the CORE enforces
 * so a single satellite cannot starve the socket/pod. Over-budget batches get a
 * retryable ack (resend later) and a warning - never a disconnect.
 */
export const TELEMETRY_BUDGET_BYTES_PER_MIN = 64 * 1024 * 1024;

/**
 * How long the AGENT waits for a `telemetry_ack` before resending a batch by its
 * (still-inflight) batchId.
 */
export const TELEMETRY_ACK_TIMEOUT_MS = 30_000;

/**
 * How often the AGENT's telemetry sender pumps buffered items into batches while
 * connected and under the credit window.
 */
export const TELEMETRY_PUMP_INTERVAL_MS = 250;
