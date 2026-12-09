// Access rules + resource types
export {
  tracestreamAccess,
  tracestreamAccessRules,
  tracestreamResourceTypes,
} from "./access";
export { tracestreamCapabilities } from "./capabilities";

// Routes
export { tracestreamRoutes } from "./routes";
export { tracestreamSettingsSection } from "./settings";

// Cross-plugin "View trace" deep-link builder (shared by tracestream's own
// fillers and metricstream's exemplar jump-off).
export { buildViewTraceHref } from "./view-trace-link";
export { buildSignalsTraceHref } from "./signals-trace-link";

// Plugin metadata
export * from "./plugin-metadata";

// Source token FORMAT helpers (browser-safe; cktr_ prefix)
export * from "./token";

// Schemas and inferred types
export * from "./ids";
export * from "./schemas";
export * from "./multi-stream-schemas";

// Dashboard signal event-type set (shared by the backend status query + the
// frontend signals deriver so they cannot drift).
export * from "./signal-event-types";

// Browser-safe trace ingest parsing (OTLP protobuf/JSON + native JSON) + clamp
export * from "./ingest";

// Realtime signals
export * from "./signals";

// Frontend slots (fillable by other plugins)
export * from "./slots";

// Health-check integration identifiers (strategy id + dropdown resolvers)
export * from "./health-resolvers";

// RPC contract + client definition
export {
  tracestreamContract,
  TracestreamApi,
  type TracestreamContract,
} from "./rpc-contract";
export * from "./ai-projections";
export * from "./dashboard-data-source";
export * from "./dashboard-frames";
export * from "./status-kind";
export * from "./tour";
