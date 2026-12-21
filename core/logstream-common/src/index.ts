// Access rules + resource types
export * from "./access";
export { logstreamCapabilities } from "./capabilities";

// Routes
export { logstreamRoutes } from "./routes";
export { logstreamSettingsSection } from "./settings";

// Plugin metadata
export * from "./plugin-metadata";

// Severity banding helpers
export * from "./severity";

// Backtracking-safety analysis for user-authored ingest regexes
export * from "./regex-safety";

// Source token helpers
export * from "./token";

// Schemas and inferred types
export * from "./ids";
export * from "./schemas";
export * from "./settings-form";
export * from "./multi-stream-schemas";

// Log-pattern alerts (a health check on one pattern): schemas + lookup helpers
export * from "./pattern-alerts";

// Pattern muting (alerting exclusion) schemas + pure helpers
export * from "./pattern-mute";

// Dashboard signal event-type set (shared by the backend status query + the
// frontend signals deriver so they cannot drift).
export * from "./signal-event-types";

// Realtime signals
export * from "./signals";

// Frontend slots (fillable by other plugins)
export * from "./slots";

// Health-check dropdown resolver names (shared by backend annotations + frontend)
export * from "./health-resolvers";

// RPC contract + client definition
export {
  logstreamContract,
  LogstreamApi,
} from "./rpc-contract";

// Pure ingest parsing / normalization (shared by the backend ingest area and
// the satellite-side telemetry agent; browser-safe - see the guard test).
export * from "./ingest/normalize";
export * from "./ingest/protobuf/otlp";
export * from "./ingest/protobuf/otlp-encode";
export * from "./ingest/parse/otlp";
export * from "./ingest/parse/native";
export * from "./ingest/parse/syslog";
export * from "./ingest/syslog/framing";
export * from "./ingest/satellite-relay";
export * from "./ai-projections";
export * from "./dashboard-data-source";
export * from "./dashboard-frames";
export * from "./status-kind";
export * from "./tour";
export * from "./ai-tools";
export * from "./problems";
export * from "./problem-story-links";
