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
export {
  currentRatePerMinute,
} from "./activity-rate";
export * from "./records";

// Source instance / source type schemas
export * from "./schemas";
export * from "./ai-projections";

// Realtime signals
export * from "./signals";

// Satellite pull-capability wire contracts (shared by the core handler and the
// satellite-side scheduler; browser-safe pure zod + converters)
export {
  TELEMETRY_PULL_ADVERTISED_CAPABILITY,
  TELEMETRY_PULL_CAPABILITY_KIND,
  type TelemetryPullBatchEntry,
  TelemetryPullBatchEntrySchema,
  TelemetryPullBatchSchema,
  type TelemetryPullConfig,
  TelemetryPullConfigSchema,
  type TelemetryPullInstanceConfig,
  TelemetryPullInstanceConfigSchema,
  type TelemetryPullSecretRequest,
  TelemetryPullSecretRequestSchema,
  type TelemetryPullSecretResponse,
  TelemetryPullSecretResponseSchema,
  type TelemetryPullStatus,
  TelemetryPullStatusEntrySchema,
  TelemetryPullStatusSchema,
  type WireExemplar,
  WireExemplarSchema,
  type WireLogRecord,
  WireLogRecordSchema,
  type WireMetricPoint,
  WireMetricPointSchema,
  type WirePullRecords,
  WirePullRecordsSchema,
  type WireSpan,
  WireSpanSchema,
  countWireRecords,
  wirePullRecordsToNormalized,
} from "./satellite/pull-capability";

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
export {
  type AuthorizedStreamScope,
  CountAcrossStreamsResultSchema,
  CountAcrossStreamsSchema,
  MAX_COUNTED_STREAMS,
  MAX_SCOPE_IDS,
  MULTI_STREAM_ACCESS_NOTE,
  MULTI_STREAM_COUNT_ACCESS_NOTE,
  type ScopeCandidateStream,
  type ScopedStream,
  ScopedStreamSchema,
  StreamCountEntrySchema,
  type StreamScopeInput,
  StreamScopeInputSchema,
  type StreamScopeResult,
  StreamScopeResultSchema,
  authorizeStreamScope,
  filterStreamsByEnvironment,
  resolveStreamScopeCandidates,
  scopeResult,
} from "./multi-stream";

// Signals explorer (/signals/:kind): tab slot + URL filter codec.
export {
  SIGNALS_EXPLORER_GATE,
  SIGNALS_FILTER_KEYS,
  SIGNALS_FILTER_LABELS,
  type SignalsExplorerTabContext,
  type SignalsExplorerTabMetadata,
  SignalsExplorerTabSlot,
  type SignalsFilterKey,
  type SignalsFilterOption,
  type SignalsFilterOptions,
  type SignalsFilters,
  type SignalsFiltersPatch,
  SignalsFiltersSchema,
  type SignalsOpenAsQuery,
  type SignalsTabCount,
  type SignalsTabCountArgs,
  type SignalsTabNoun,
  applySignalsFiltersPatch,
  buildSignalsHref,
  buildSignalsStreamScope,
  emptySignalsFilters,
  mergeStreamOptions,
  needsFilterOptions,
  readSignalsFilters,
  resolveSignalsTab,
  toSignalsTabCount,
  writeSignalsFilters,
} from "./signals-explorer";
export * from "./tour";

// Problems: "Telemetry source failing" kind + its follow target and alert type.
export * from "./problems";

// Stream settings forms: shared details fields, the sample-rate field kind and
// the stream <-> form value mapping used by the log, metric and trace streams.
export * from "./stream-settings-form";
export * from "./system-links-slot";
export * from "./problem-story-links";
export * from "./create-stream-slot";

// The words for log, metric and trace streams, shared by the three plugins.
export {
  emptyStreamsText,
  STREAM_FACT_LABELS,
  STREAM_KIND_WORDS,
} from "./stream-kinds";
