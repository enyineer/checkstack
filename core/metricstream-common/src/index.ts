// Access rules + resource types
export * from "./access";
export { metricstreamCapabilities } from "./capabilities";

// Routes
export { metricstreamRoutes } from "./routes";
export { metricstreamSettingsSection } from "./settings";

// Plugin metadata
export * from "./plugin-metadata";

// Source token FORMAT helpers (browser-safe; ckms_ prefix)
export {
  METRICSTREAM_TOKEN_PREFIX,
  extractIngestToken,
} from "./token";

// Schemas and inferred types
export * from "./ids";
export {
  type BucketGrain,
  BucketGrainSchema,
  COUNTER_KINDS,
  type CounterKind,
  CounterKindSchema,
  type CreateMetricStream,
  CreateMetricStreamSchema,
  DEFAULT_METRIC_STREAM_CONFIG,
  DEFAULT_SCRAPE_TIMEOUT_MS,
  type GetMetricBuckets,
  type GetMetricBucketsByLabel,
  type GetMetricBucketsByLabelResult,
  GetMetricBucketsByLabelResultSchema,
  GetMetricBucketsByLabelSchema,
  type GetMetricBucketsResult,
  GetMetricBucketsResultSchema,
  GetMetricBucketsSchema,
  IMPORTANT_EVENT_TYPES,
  type ImportantEvent,
  type ImportantEventCursor,
  ImportantEventCursorSchema,
  ImportantEventSchema,
  type ImportantEventType,
  ImportantEventTypeSchema,
  type LabelFilter,
  LabelFilterSchema,
  type ListImportantEvents,
  type ListImportantEventsResult,
  ListImportantEventsResultSchema,
  ListImportantEventsSchema,
  type ListLabelKeys,
  ListLabelKeysResultSchema,
  ListLabelKeysSchema,
  type ListLabelValues,
  ListLabelValuesResultSchema,
  ListLabelValuesSchema,
  type ListMetricNames,
  ListMetricNamesResultSchema,
  ListMetricNamesSchema,
  type ListMetricSeries,
  ListMetricSeriesResultSchema,
  ListMetricSeriesSchema,
  type ListStreamSummariesResult,
  ListStreamSummariesResultSchema,
  MAX_CHART_EXEMPLARS,
  MAX_GROUP_BY_VALUES,
  MAX_LABEL_CHARS,
  MAX_LABEL_FILTERS,
  MAX_METRIC_NAME_CHARS,
  MAX_SELECTED_SERIES,
  METRIC_AGGREGATIONS,
  METRIC_TYPES,
  MIN_SCRAPE_INTERVAL_SECONDS,
  type MetricAggregation,
  type MetricBucketPoint,
  MetricBucketPointSchema,
  type MetricNameInfo,
  MetricNameInfoSchema,
  type MetricSeriesInfo,
  MetricSeriesInfoSchema,
  type MetricStream,
  type MetricStreamConfig,
  MetricStreamConfigInputSchema,
  MetricStreamConfigSchema,
  MetricStreamSchema,
  type MetricStreamSummary,
  MetricStreamSummarySchema,
  type MetricType,
  MetricTypeSchema,
  type MetricWindowCollectorConfig,
  MetricWindowCollectorConfigSchema,
  type MetricWindowResult,
  MetricWindowResultSchema,
  type NormalizedDatapoint,
  NormalizedDatapointSchema,
  RATIO_OPERAND_FIELDS,
  RATIO_OPERAND_FIELD_LABELS,
  type RatioConfigIssue,
  type RatioOperandField,
  RatioOperandFieldSchema,
  type RecordImportantEventInput,
  RecordImportantEventSchema,
  SCRAPE_TARGET_URL_SCHEMES,
  ScrapeTargetUrlSchema,
  type StreamActivity,
  StreamActivitySchema,
  type StreamForPicker,
  StreamForPickerSchema,
  type StreamOverview,
  StreamOverviewSchema,
  type UpdateMetricStream,
  UpdateMetricStreamSchema,
  collectRatioConfigIssues,
  collectRatioTypeIssues,
  isRatioEnabled,
  metricWindowRatioConfigShape,
} from "./schemas";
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
} from "./rpc-contract";

// Satellite capability wire contracts (shared by the core handlers and the
// satellite-side forwarder; browser-safe - see the guard test). Only the
// push-forward capability remains; scraping moved to the telemetry pull source.
export {
  METRICSTREAM_TELEMETRY_KIND,
  type MetricstreamForwardBatch,
  MetricstreamForwardBatchSchema,
  type WireDatapoint,
  WireDatapointSchema,
  type WireExemplar,
  WireExemplarSchema,
  wireDatapointToNormalized,
} from "./satellite/forward-capability";

// Pure ingest parsing / normalization (shared by the backend ingest area and
// the satellite-side telemetry agent; browser-safe - see the guard test).
export {
  clampDatapointTs,
} from "./ingest/clamp";
export {
  type PromParseResult,
  parsePrometheusText,
} from "./sources/prometheus/text-parse";
export * from "./sources/prometheus/scrape-shaping";
export * from "./sources/prometheus/read-capped-text";
export {
  type OtlpExemplar,
  type OtlpHistogramPoint,
  type OtlpMetric,
  type OtlpMetricData,
  type OtlpMetricsPayload,
  type OtlpNumberPoint,
  type OtlpResourceMetrics,
  type OtlpSummaryPoint,
  decodeExportMetricsServiceRequest,
} from "./sources/otlp/decode";
export * from "./sources/otlp/normalize";
export * from "./sources/otlp/json";
export * from "./sources/native/parse";
export {
  projectStreamListForModel,
} from "./ai-projections";
export * from "./dashboard-data-source";
export {
  type MetricKind,
  type MetricReadPlan,
  type MetricSeriesResult,
  buildMetricFrames,
  defaultMetricQuery,
  describeMetricQuery,
  mapMetricUnit,
  maxEditableLabelFilters,
  metricReadSeries,
  planMetricRead,
  seriesLimitNotice,
} from "./metric-frames";
export * from "./status-kind";
export * from "./tour";
export * from "./problems";
export * from "./settings-form";
export * from "./problem-story-links";
