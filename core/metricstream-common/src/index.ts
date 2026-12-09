// Access rules + resource types
export {
  metricstreamAccess,
  metricstreamAccessRules,
  metricstreamResourceTypes,
} from "./access";
export { metricstreamCapabilities } from "./capabilities";

// Routes
export { metricstreamRoutes } from "./routes";
export { metricstreamSettingsSection } from "./settings";

// Plugin metadata
export * from "./plugin-metadata";

// Source token FORMAT helpers (browser-safe; ckms_ prefix)
export * from "./token";

// Schemas and inferred types
export * from "./ids";
export * from "./schemas";
export * from "./multi-stream-schemas";

// Dashboard signal event-type set (shared by the backend status query + the
// frontend signals deriver so they cannot drift).
export * from "./signal-event-types";

// Realtime signals
export * from "./signals";

// Health-check dropdown resolver names (shared by backend annotations + frontend)
export * from "./health-resolvers";

// RPC contract + client definition
export {
  metricstreamContract,
  MetricstreamApi,
  type MetricstreamContract,
} from "./rpc-contract";

// Satellite capability wire contracts (shared by the core handlers and the
// satellite-side forwarder; browser-safe - see the guard test). Only the
// push-forward capability remains; scraping moved to the telemetry pull source.
export * from "./satellite/forward-capability";

// Pure ingest parsing / normalization (shared by the backend ingest area and
// the satellite-side telemetry agent; browser-safe - see the guard test).
export * from "./ingest/clamp";
export * from "./sources/prometheus/text-parse";
export * from "./sources/prometheus/scrape-shaping";
export * from "./sources/prometheus/read-capped-text";
export * from "./sources/otlp/decode";
export * from "./sources/otlp/normalize";
export * from "./sources/otlp/json";
export * from "./sources/native/parse";
export * from "./ai-projections";
export * from "./dashboard-data-source";
export * from "./metric-frames";
export * from "./status-kind";
export * from "./tour";
