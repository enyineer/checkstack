// Access rules + resource types
export * from "./access";
export { telemetryCapabilities } from "./capabilities";

// Plugin metadata
export * from "./plugin-metadata";

// Routes
export { telemetryRoutes } from "./routes";
export { telemetrySettingsPage } from "./settings";

// Signal model (logs/metrics/traces) + normalized records
export * from "./signal-model";
export * from "./activity-rate";
export * from "./records";

// Source instance / source type schemas
export * from "./schemas";
export * from "./ai-projections";

// Realtime signals
export * from "./signals";

// Satellite pull-capability wire contracts (shared by the core handler and the
// satellite-side scheduler; browser-safe pure zod + converters)
export * from "./satellite/pull-capability";

// Built-in derive source type ids (shared by the platform backend registration
// and the source descriptors)
export * from "./derive-types";

// Shared schemas for explicit stream -> catalog-system links
export * from "./system-links";

// RPC contract + client definition
export {
  telemetryContract,
  TelemetryApi,
} from "./rpc-contract";
export * from "./status-kind";

// Multi-stream reads (Signals explorer): shared scope schema + the pure,
// handler-enforced read authorization decision.
export * from "./multi-stream";

// Signals explorer (/signals/:kind): tab slot + URL filter codec.
export * from "./signals-explorer";
export * from "./tour";

// Problems: "Telemetry source failing" kind + its follow target and alert type.
export * from "./problems";

// Stream settings forms: shared details fields, the sample-rate field kind and
// the stream <-> form value mapping used by the log, metric and trace streams.
export * from "./stream-settings-form";
export * from "./system-links-slot";
export * from "./problem-story-links";
