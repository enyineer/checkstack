// Access rules + resource types
export * from "./access";
export { logstreamCapabilities } from "./capabilities";

// Routes
export { logstreamRoutes } from "./routes";
export { logstreamSettingsSection } from "./settings";

// Plugin metadata
export * from "./plugin-metadata";

// Severity banding helpers
export {
  SEVERITY_BANDS,
  SEVERITY_BAND_RANK,
  SEVERITY_NUMBER_FOR_BAND,
  type SeverityBand,
  bandFromSeverityNumber,
  worstBand,
} from "./severity";

// Backtracking-safety analysis for user-authored ingest regexes

// Source token helpers
export {
  TOKEN_DISPLAY_PREFIX_LENGTH,
  TOKEN_PREFIX,
  extractIngestToken,
} from "./token";

// Schemas and inferred types
export * from "./ids";
export {
  type BucketGrain,
  BucketGrainSchema,
  type CreateLogStream,
  CreateLogStreamSchema,
  type CreatePattern,
  CreatePatternSchema,
  DEFAULT_LOG_STREAM_CONFIG,
  type DeletePattern,
  DeletePatternSchema,
  type EventCursor,
  EventCursorSchema,
  type FindEventsByTraceId,
  type FindEventsByTraceIdMatch,
  FindEventsByTraceIdMatchSchema,
  type FindEventsByTraceIdResult,
  FindEventsByTraceIdResultSchema,
  FindEventsByTraceIdSchema,
  type GetBuckets,
  GetBucketsSchema,
  IMPORTANT_EVENT_TYPES,
  type ImportantEvent,
  type ImportantEventCursor,
  ImportantEventCursorSchema,
  ImportantEventSchema,
  type ImportantEventType,
  ImportantEventTypeSchema,
  type IngestCounters,
  IngestCountersSchema,
  type IngestedLine,
  IngestedLineSchema,
  patternTextOf,
  type ListImportantEvents,
  type ListImportantEventsResult,
  ListImportantEventsResultSchema,
  ListImportantEventsSchema,
  type ListPatternVariables,
  type ListPatternVariablesResult,
  ListPatternVariablesResultSchema,
  ListPatternVariablesSchema,
  type ListPatterns,
  ListPatternsSchema,
  type ListServiceNamesResult,
  ListServiceNamesResultSchema,
  ListServiceNamesSchema,
  type ListStreamSummariesResult,
  ListStreamSummariesResultSchema,
  type LogEvent,
  LogEventSchema,
  type LogPattern,
  LogPatternSchema,
  type LogStream,
  type LogStreamConfig,
  LogStreamConfigInputSchema,
  LogStreamConfigSchema,
  LogStreamSchema,
  type LogStreamSummary,
  LogStreamSummarySchema,
  MAX_LOG_LINE_CHARS,
  MAX_LOG_SEARCH_TEXT_CHARS,
  MAX_SERVICE_NAME_SUGGESTIONS,
  MAX_SEVERITY_PATTERN_OVERRIDES,
  MAX_TRACE_CORRELATION_STREAMS,
  MAX_TRACE_EXTRACTION_PATHS,
  type MaskLine,
  type MaskLineResult,
  MaskLineResultSchema,
  MaskLineSchema,
  PATTERN_ORIGINS,
  type PatternBucketPoint,
  PatternBucketPointSchema,
  type PatternBucketsResult,
  PatternBucketsResultSchema,
  type PatternMatchSample,
  PatternMatchSampleSchema,
  type PatternOrigin,
  PatternOriginSchema,
  type PatternVariableSample,
  PatternVariableSampleSchema,
  type PatternVariableWindow,
  PatternVariableWindowSchema,
  type RecordImportantEventInput,
  RecordImportantEventSchema,
  type SearchEvents,
  type SearchEventsResult,
  SearchEventsResultSchema,
  SearchEventsSchema,
  type SetPatternHidden,
  SetPatternHiddenSchema,
  SeverityBandSchema,
  type SeverityBucketPoint,
  SeverityBucketPointSchema,
  type SeverityBucketsResult,
  SeverityBucketsResultSchema,
  SeverityPatternOverrideSchema,
  type SeverityRules,
  SeverityRulesSchema,
  type StreamActivity,
  StreamActivitySchema,
  type StreamForPicker,
  StreamForPickerSchema,
  type StreamOverview,
  StreamOverviewSchema,
  type StreamSeverityTotals,
  StreamSeverityTotalsSchema,
  type TestPattern,
  type TestPatternResult,
  TestPatternResultSchema,
  TestPatternSchema,
  type TraceExtractionFieldRule,
  TraceExtractionFieldRuleSchema,
  type TraceExtractionRules,
  TraceExtractionRulesSchema,
  findTraceExtractionProblem,
  type UpdateLogStream,
  UpdateLogStreamSchema,
} from "./schemas";
export * from "./settings-form";
export * from "./multi-stream-schemas";

// Log-pattern alerts (a health check on one pattern): schemas + lookup helpers
export {
  LOGSTREAM_QUALIFIED_STRATEGY_ID,
  ListPatternAlertsResultSchema,
  ListPatternAlertsSchema,
  PATTERN_OCCURRENCE_QUALIFIED_COLLECTOR_ID,
  type PatternAlert,
  type PatternAlertCandidate,
  PatternAlertSchema,
  findPatternAlerts,
} from "./pattern-alerts";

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
export {
  type ClampedTimestamp,
  type CompiledTraceExtraction,
  DEFAULT_ATTRIBUTES_CAP_BYTES,
  type ResolvedSeverity,
  applySeverityValueMap,
  applyTraceExtraction,
  capAttributes,
  clampEventTimestamp,
  compileTraceExtraction,
  normalizeTraceId,
  resolveSeverity,
  truncateBody,
} from "./ingest/normalize";
export * from "./ingest/protobuf/otlp";
export * from "./ingest/protobuf/otlp-encode";
export * from "./ingest/parse/otlp";
export * from "./ingest/parse/native";
export {
  type ParsedSyslog,
  parseSyslog5424,
  syslogToNormalizedLogRecord,
} from "./ingest/parse/syslog";
export {
  type FramerResult,
  SyslogFramer,
} from "./ingest/syslog/framing";
export * from "./ingest/satellite-relay";
export {
  projectLogEventsForModel,
  projectMultiStreamLogEventsForModel,
  projectPatternsForModel,
  projectTraceCorrelationForModel,
} from "./ai-projections";
export * from "./dashboard-data-source";
export {
  type LogsWallSummary,
  buildLogsWallSummary,
  pivotBuckets,
  severityBucketsToFrame,
} from "./dashboard-frames";
export * from "./status-kind";
export * from "./tour";
export * from "./ai-tools";
export * from "./problems";
export * from "./problem-story-links";
