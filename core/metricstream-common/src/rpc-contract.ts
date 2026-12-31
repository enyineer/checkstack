import { createClientDefinition, proc, whenInput } from "@checkstack/common";
import { z } from "zod";
import { projectStreamListForModel } from "./ai-projections";
import {
  ListLinkedStreamStatusesResultSchema,
  ListLinkedStreamStatusesSchema,
  ListStreamsForSystemResultSchema,
  ListStreamsForSystemSchema,
  ListSystemLinksResultSchema,
  ListSystemLinksSchema,
  SetSystemLinksSchema,
  CountAcrossStreamsResultSchema,
  CountAcrossStreamsSchema,
  MULTI_STREAM_ACCESS_NOTE,
  MULTI_STREAM_COUNT_ACCESS_NOTE,
  OwningTeamIdSchema,
} from "@checkstack/telemetry-common";
import {
  ListMetricNamesAcrossStreamsSchema,
  ListMetricNamesAcrossStreamsResultSchema,
} from "./multi-stream-schemas";
import { metricstreamAccess, metricstreamResourceTypes } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import { MetricStreamIdSchema } from "./ids";
import {
  MetricStreamSchema,
  CreateMetricStreamSchema,
  UpdateMetricStreamSchema,
  MetricStreamConfigInputSchema,
  ListMetricNamesSchema,
  ListMetricNamesResultSchema,
  ListLabelKeysSchema,
  ListLabelKeysResultSchema,
  ListLabelValuesSchema,
  ListLabelValuesResultSchema,
  ListMetricSeriesSchema,
  ListMetricSeriesResultSchema,
  GetMetricBucketsSchema,
  GetMetricBucketsResultSchema,
  GetMetricBucketsByLabelSchema,
  GetMetricBucketsByLabelResultSchema,
  ListImportantEventsSchema,
  ListImportantEventsResultSchema,
  StreamOverviewSchema,
  StreamForPickerSchema,
  ListStreamSummariesResultSchema,
} from "./schemas";

/** Whether an update of a stream says how long its data is kept. */
const changesRetention = whenInput({
  schema: z.object({
    body: z.object({ config: MetricStreamConfigInputSchema.optional() }),
  }),
  is: ({ body: { config } }) =>
    [
      config?.minuteRetentionHours,
      config?.hourlyRetentionDays,
    ].some((value) => value !== undefined),
});

/**
 * Metric stream RPC contract (oRPC contract-first). Every write proc declares
 * exactly one `instanceAccess` mode so team-scoping stays coherent with the
 * frontend gates (see `.claude/rules/rlac.md`). Streams are the only
 * team-scopable resource; metrics / buckets / events are all scoped by their
 * owning `streamId`. Push-token management lives on the telemetry platform (a
 * `metricstream.push` source instance) - the plugin no longer exposes token
 * mint/list/revoke RPCs. The instanceAccess choices mirror logstream's reviewed
 * contract exactly.
 */
export const metricstreamContract = {
  // ==========================================================================
  // STREAM CRUD
  // ==========================================================================

  /** Create a stream. A team member with a create-capability grant may pass a
   * requested owning `teamId`; the middleware writes the owning-team grant for
   * the created `id`. */
  createStream: proc({
    ai: {
      label: "Create metric stream",
      effect: "mutate",
      description:
        "Create a metric stream (a named container that metrics are ingested into), optionally for one catalog environment (environmentId: the id of an environment that exists in the catalog, found with {{tool:catalog.listEnvironments}}; omit it to show the stream in all environments). Add an ingestion source for it with {{tool:telemetry.createSource}}.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.manage],
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
  })
    .input(CreateMetricStreamSchema.extend({ teamId: OwningTeamIdSchema }))
    .output(MetricStreamSchema),

  updateStream: proc({
    ai: {
      label: "Update metric stream",
      effect: "mutate",
      // Shorter retention deletes stored data at the next cleanup.
      destructiveWhen: changesRetention,
      description:
        "Update a metric stream's name, description, environment (environmentId: must be an environment that exists in the catalog, found with {{tool:catalog.listEnvironments}}; null clears it so the stream shows in all environments) or settings by id. Find the stream id with {{tool:metricstream.listStreams}}.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.manage],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .route({ method: "PATCH" })
    .input(z.object({ id: MetricStreamIdSchema, body: UpdateMetricStreamSchema }))
    .output(MetricStreamSchema),

  deleteStream: proc({
    ai: {
      label: "Delete metric stream",
      effect: "destructive",
      description:
        "Delete a metric stream by id together with all of its stored metrics. This cannot be undone. Find the stream id with {{tool:metricstream.listStreams}}.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.manage],
    instanceAccess: { by: "id", idParam: "id" },
    deletes: { resourceType: metricstreamResourceTypes.stream, idParam: "id" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: MetricStreamIdSchema }))
    .output(z.void()),

  /** List streams the caller may read (post-filtered by grant). */
  listStreams: proc({
    ai: {
      label: "List metric streams",
      effect: "read",
      callAssistant: true,
      id: "metricstream.listStreams",
      description:
        "List the metric streams you can read (id, name, description). Use this first to find a stream id, then call {{tool:metricstream.listMetricNames}} to see its metrics and {{tool:metricstream.metricBuckets}} to query values.",
      projectResult: projectStreamListForModel,
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "listFilter" },
  }).output(z.object({ streams: z.array(MetricStreamSchema) })),

  /**
   * Batch row data for the streams-list page in ONE set-based batch (avoids a
   * per-row N+1). Post-filtered by grant on each summary's `id` (the stream id)
   * via `listFilter` - the item field MUST be `id`.
   */
  listStreamSummaries: proc({
    ai: {
      label: "List metric stream summaries",
      effect: "read",
      callAssistant: true,
      description:
        "List every metric stream you can read with recent activity and series counts in one call. Use this for a quick overview across streams before querying metrics.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "listFilter" },
  }).output(ListStreamSummariesResultSchema),

  /** Read a single stream, authorized against the caller's grant on its id. */
  getStream: proc({
    ai: {
      label: "Get metric stream",
      effect: "read",
      callAssistant: true,
      description:
        "Get one metric stream's configuration by id. Find the stream id with {{tool:metricstream.listStreams}}.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: MetricStreamIdSchema }))
    .output(MetricStreamSchema),

  /**
   * Compact id+name list for the healthcheck strategy config dropdown and future
   * pickers. `type-scoped` so a team-scoped stream manager (a grant on ANY
   * stream, or create-capability) can populate the picker without the global
   * rule - the exact fix rlac.md prescribes over `global: true` for an editor
   * helper reached by team-scoped managers.
   */
  listStreamsForPicker: proc({
    ai: {
      label: "List metric streams for picker",
      effect: "read",
      callAssistant: true,
      description:
        "List the metric streams you can access as compact { id, name } entries. Same streams as {{tool:metricstream.listStreams}} in a smaller shape.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "type" },
    accessNote: {
      summary:
        "Lists only the streams the caller can read (the global read rule minus team-private streams, or team grants); a creator-only caller gets an empty list.",
    },
  }).output(z.array(StreamForPickerSchema)),

  // ==========================================================================
  // AUTOCOMPLETE + VIEWER READS (read; scoped by the owning stream id)
  // ==========================================================================

  /** Metric-name autocomplete (reads metric_names; cheap). */
  listMetricNames: proc({
    ai: {
      label: "List metric names",
      effect: "read",
      callAssistant: true,
      id: "metricstream.listMetricNames",
      description:
        "List the metric names registered on a stream, given its streamId (resolve it with {{tool:metricstream.listStreams}} first). Optionally filter with query and cap with limit. Returns each metric's name, type, unit and series count. Use this to discover what a stream measures before calling {{tool:metricstream.metricBuckets}}.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(ListMetricNamesSchema)
    .output(ListMetricNamesResultSchema),

  /**
   * Metric names across several streams (the Signals explorer). Handler-
   * enforced authorization: the handler narrows the scope to the caller's
   * readable streams with the `listFilter` read-visibility hook BEFORE it queries
   * (pure decision + behavioral test in telemetry-common `multi-stream.ts`).
   */
  listMetricNamesAcrossStreams: proc({
    ai: {
      label: "List metric names across metric streams",
      effect: "read",
      callAssistant: true,
      id: "metricstream.listMetricNamesAcrossStreams",
      description:
        "List the metric names registered across several metric streams at once: the streams linked to systemIds, explicit streamIds, or every stream you can read (at most 20 per call). Each entry names its streamId, type, unit and series count. Use this to find what a system measures before calling {{tool:metricstream.metricBuckets}} on one stream.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "listFilter" },
    accessNote: MULTI_STREAM_ACCESS_NOTE,
  })
    .input(ListMetricNamesAcrossStreamsSchema)
    .output(ListMetricNamesAcrossStreamsResultSchema),

  countSeriesAcrossStreams: proc({
    ai: {
      label: "Count series across metric streams",
      effect: "read",
      callAssistant: true,
      id: "metricstream.countSeriesAcrossStreams",
      description:
        "Count the metric series that reported over a from/to window across several metric streams in one call (a series is one metric name with one label set): the streams linked to systemIds, explicit streamIds, or every stream you can read, optionally only those of one environmentId (streams without an environment always count). Returns the total and the per-stream totals. Cheap: read it before listing names with {{tool:metricstream.listMetricNamesAcrossStreams}}.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "listFilter" },
    accessNote: MULTI_STREAM_COUNT_ACCESS_NOTE,
  })
    .input(CountAcrossStreamsSchema)
    .output(CountAcrossStreamsResultSchema),

  countMetricsAcrossStreams: proc({
    ai: {
      label: "Count metrics across metric streams",
      effect: "read",
      callAssistant: true,
      id: "metricstream.countMetricsAcrossStreams",
      description:
        "Count the metrics that reported over a from/to window across several metric streams in one call (a metric is one name in one stream, however many label sets it has): the streams linked to systemIds, explicit streamIds, or every stream you can read, optionally only those of one environmentId (streams without an environment always count). Returns the total and the per-stream totals. Cheap: read it before listing names with {{tool:metricstream.listMetricNamesAcrossStreams}}.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "listFilter" },
    accessNote: MULTI_STREAM_COUNT_ACCESS_NOTE,
  })
    .input(CountAcrossStreamsSchema)
    .output(CountAcrossStreamsResultSchema),

  /** DISTINCT label keys for a metric (bounded scan of metric_series). */
  listLabelKeys: proc({
    ai: {
      label: "List metric label keys",
      effect: "read",
      callAssistant: true,
      description:
        "List the distinct label keys a metric carries in a stream. Use it to learn which labelFilters {{tool:metricstream.metricBuckets}} accepts. Find metric names with {{tool:metricstream.listMetricNames}}.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(ListLabelKeysSchema)
    .output(ListLabelKeysResultSchema),

  // ==========================================================================
  // SYSTEM LINKS (explicit stream -> catalog-system mapping; shared schemas
  // live in @checkstack/telemetry-common - see system-links.ts there)
  // ==========================================================================

  /** Systems this stream is explicitly linked to. */
  listSystemLinks: proc({
    ai: {
      label: "List metric stream system links",
      effect: "read",
      callAssistant: true,
      description:
        "List the catalog systems a metric stream is explicitly linked to, by streamId. Find systems with {{tool:catalog.listSystems}}.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(ListSystemLinksSchema)
    .output(ListSystemLinksResultSchema),

  /**
   * Replace the stream's linked-system set. The handler MUST verify the
   * caller can READ every NEWLY ADDED system (the diff against the persisted
   * set; retained/removed ids need no readability) via a USER-scoped catalog
   * `listSystems` membership pass BEFORE persisting - a stream manager cannot
   * expose a system they cannot see, but is never dead-locked by a link
   * someone else authorized.
   */
  setSystemLinks: proc({
    ai: {
      label: "Set metric stream system links",
      effect: "mutate",
      description:
        "Replace the set of catalog systems a metric stream is linked to, by streamId. The list you send becomes the full set, so include the links you want to keep. You can only add systems you can read.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.manage],
    instanceAccess: { by: "id", idParam: "streamId" },
    accessNote: {
      summary:
        "beyond MANAGE on the stream, every system you ADD to the links must be " +
        "one you can READ (you cannot expose a stream to a system you cannot " +
        "see); already-linked systems are unaffected.",
    },
  })
    .input(SetSystemLinksSchema)
    .output(z.void()),

  /**
   * Streams linked to one system (the catalog system page direction),
   * post-filtered to the caller's readable streams (`listFilter` - each
   * stream's `id` is the key).
   */
  listStreamsForSystem: proc({
    ai: {
      label: "List metric streams for system",
      effect: "read",
      callAssistant: true,
      description:
        "List the metric streams linked to one catalog system. Find the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "listFilter" },
  })
    .input(ListStreamsForSystemSchema)
    .output(ListStreamsForSystemResultSchema),

  /**
   * Bulk signal-state lookup for the dashboard's system signals: the newest
   * recent important event per linked stream, for all requested systems in
   * one call. Post-filtered to readable streams (`listFilter`).
   */
  listLinkedStreamStatuses: proc({
    ai: {
      label: "List linked metric stream statuses",
      effect: "read",
      callAssistant: true,
      description:
        "Get the newest recent important metric event per linked stream for one or more catalog systems in a single call.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "listFilter" },
  })
    .input(ListLinkedStreamStatusesSchema)
    .output(ListLinkedStreamStatusesResultSchema),

  /** DISTINCT label values for a (metric, key) pair (bounded + limit). */
  listLabelValues: proc({
    ai: {
      label: "List metric label values",
      effect: "read",
      callAssistant: true,
      description:
        "List the distinct values of one label key for a metric, optionally narrowed with query and capped with limit. Find keys with {{tool:metricstream.listLabelKeys}}.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(ListLabelValuesSchema)
    .output(ListLabelValuesResultSchema),

  /** Sample concrete series for a metric (metrics browser). */
  listMetricSeries: proc({
    ai: {
      label: "List metric series",
      effect: "read",
      callAssistant: true,
      description:
        "List a sample of the concrete series (label combinations) of one metric, capped with limit. Prefer {{tool:metricstream.metricBuckets}} for values over time; use this only to see which series exist.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(ListMetricSeriesSchema)
    .output(ListMetricSeriesResultSchema),

  /** Windowed buckets for a metric selection (charts + overview quick-chart). */
  getMetricBuckets: proc({
    ai: {
      label: "Get metric buckets",
      effect: "read",
      callAssistant: true,
      id: "metricstream.metricBuckets",
      description:
        "Query a metric's values over a time window as compact time buckets (count, sum, min, max and last per bucket). Give streamId and metricName (discover them with {{tool:metricstream.listStreams}} and {{tool:metricstream.listMetricNames}}), a from/to window, optional labelFilters and an optional grain (otherwise minute or hour is picked from the window). Use this for any question about the value, trend or rate of a metric over the last hours or days.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(GetMetricBucketsSchema)
    .output(GetMetricBucketsResultSchema),

  /**
   * The same buckets split by a label. The values are ranked on the server over
   * all of them, so what has no series of its own is in `other`, never missing.
   */
  getMetricBucketsByLabel: proc({
    ai: {
      label: "Get metric buckets by label",
      effect: "read",
      callAssistant: true,
      id: "metricstream.metricBucketsByLabel",
      description:
        "Query a metric's values over a time window split by one label (groupBy, found with {{tool:metricstream.listLabelKeys}}), one series of time buckets per label value. With many values it returns the largest ones by aggregation and adds up the rest in other. Use this to compare regions, status codes, hosts and the like; use {{tool:metricstream.metricBuckets}} for the metric as a whole.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(GetMetricBucketsByLabelSchema)
    .output(GetMetricBucketsByLabelResultSchema),

  listImportantEvents: proc({
    ai: {
      label: "List important metric events",
      effect: "read",
      callAssistant: true,
      description:
        "List the important events of a metric stream (for example anomalies and threshold crossings) newest first, paged with limit and cursor. Start here for what recently changed before querying raw buckets.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(ListImportantEventsSchema)
    .output(ListImportantEventsResultSchema),

  getStreamOverview: proc({
    ai: {
      label: "Get metric stream overview",
      effect: "read",
      callAssistant: true,
      description:
        "Get a metric stream's overview: 24-hour totals, last received time and dropped-sample counters. Start here for a quick state of one stream before {{tool:metricstream.metricBuckets}}.",
    },
    userType: "authenticated",
    access: [metricstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(z.object({ streamId: MetricStreamIdSchema }))
    .output(StreamOverviewSchema),
};

/**
 * Client definition for type-safe usage.
 * Frontend: `const client = usePluginClient(MetricstreamApi);`
 * Backend:  `const client = rpcClient.forPlugin(MetricstreamApi);`
 */
export const MetricstreamApi = createClientDefinition({ plugin: pluginMetadata, contract: metricstreamContract });
