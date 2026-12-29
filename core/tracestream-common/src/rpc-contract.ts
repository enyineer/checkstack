import { createClientDefinition, proc, whenInput } from "@checkstack/common";
import { z } from "zod";
import {
  projectFindTraceByIdForModel,
  projectGetTraceForModel,
  projectSearchTracesForModel,
} from "./ai-projections";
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
  StreamScopeInputSchema,
} from "@checkstack/telemetry-common";
import {
  SearchTracesAcrossStreamsSchema,
  SearchTracesAcrossStreamsResultSchema,
  ListServicesAcrossStreamsResultSchema,
} from "./multi-stream-schemas";
import { tracestreamAccess, tracestreamResourceTypes } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import { TraceStreamIdSchema } from "./ids";
import {
  TraceStreamSchema,
  CreateTraceStreamSchema,
  UpdateTraceStreamSchema,
  TraceStreamConfigInputSchema,
  SearchTracesSchema,
  SearchTracesResultSchema,
  GetTraceSchema,
  GetTraceResultSchema,
  GetOpBucketsSchema,
  GetOpBucketsResultSchema,
  ListServicesSchema,
  ListServicesResultSchema,
  ListOperationsSchema,
  ListOperationsResultSchema,
  GetStreamOverviewSchema,
  StreamOverviewSchema,
  ListImportantEventsSchema,
  ListImportantEventsResultSchema,
  FindTraceByIdSchema,
  FindTraceByIdResultSchema,
  StreamForPickerSchema,
  ListStreamSummariesResultSchema,
} from "./schemas";

/** Whether an update of a stream says how long its data is kept. */
const changesRetention = whenInput({
  schema: z.object({
    body: z.object({ config: TraceStreamConfigInputSchema.optional() }),
  }),
  is: ({ body: { config } }) =>
    [
      config?.hotRetentionHours,
      config?.retainedTraceRetentionDays,
      config?.summaryRetentionDays,
      config?.minuteRetentionHours,
      config?.hourlyRetentionDays,
    ].some((value) => value !== undefined),
});

/**
 * Trace stream RPC contract (oRPC contract-first). Every write proc declares
 * exactly one `instanceAccess` mode so team-scoping stays coherent with the
 * frontend gates (see `.claude/rules/rlac.md`). Streams are the only
 * team-scopable resource; traces / spans / buckets / services / operations /
 * events are all scoped by their owning `streamId`. Push-token management moved
 * to the telemetry platform (`tracestream.push` source instances), so this
 * contract no longer carries token procedures. The instanceAccess choices
 * mirror metricstream's reviewed contract exactly.
 */
export const tracestreamContract = {
  // ==========================================================================
  // STREAM CRUD
  // ==========================================================================

  /** Create a stream. A team member with a create-capability grant may pass a
   * requested owning `teamId`; the middleware writes the owning-team grant for
   * the created `id`. */
  createStream: proc({
    ai: {
      label: "Create trace stream",
      effect: "mutate",
      description:
        "Create a trace stream (a named container that spans are ingested into), optionally for one catalog environment (environmentId: the id of an environment that exists in the catalog, found with {{tool:catalog.listEnvironments}}; omit it to show the stream in all environments). Add an ingestion source for it with {{tool:telemetry.createSource}}.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.manage],
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
  })
    .input(CreateTraceStreamSchema.extend({ teamId: OwningTeamIdSchema }))
    .output(TraceStreamSchema),

  updateStream: proc({
    ai: {
      label: "Update trace stream",
      effect: "mutate",
      // Shorter retention deletes stored data at the next cleanup.
      destructiveWhen: changesRetention,
      description:
        "Update a trace stream's name, description, environment (environmentId: must be an environment that exists in the catalog, found with {{tool:catalog.listEnvironments}}; null clears it so the stream shows in all environments) or settings by id. Find the stream id with {{tool:tracestream.listStreams}}.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.manage],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .route({ method: "PATCH" })
    .input(z.object({ id: TraceStreamIdSchema, body: UpdateTraceStreamSchema }))
    .output(TraceStreamSchema),

  deleteStream: proc({
    ai: {
      label: "Delete trace stream",
      effect: "destructive",
      description:
        "Delete a trace stream by id together with all of its stored traces. This cannot be undone. Find the stream id with {{tool:tracestream.listStreams}}.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.manage],
    instanceAccess: { by: "id", idParam: "id" },
    deletes: { resourceType: tracestreamResourceTypes.stream, idParam: "id" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: TraceStreamIdSchema }))
    .output(z.void()),

  /** List streams the caller may read (post-filtered by grant). */
  listStreams: proc({
    ai: {
      label: "List trace streams",
      effect: "read",
      callAssistant: true,
      description:
        "List the trace streams you can read with their configuration. Use this to resolve a stream name to the streamId that the other trace tools require.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "listFilter" },
  }).output(z.object({ streams: z.array(TraceStreamSchema) })),

  /**
   * Batch row data for the streams-list page in ONE set-based batch (avoids a
   * per-row N+1). Post-filtered by grant on each summary's `id` (the stream id)
   * via `listFilter` - the item field MUST be `id`.
   */
  listStreamSummaries: proc({
    ai: {
      label: "List trace stream summaries",
      effect: "read",
      callAssistant: true,
      description:
        "List every trace stream you can read with recent activity and error counts in one call. Use this for a quick overview across streams before searching traces.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "listFilter" },
  }).output(ListStreamSummariesResultSchema),

  /** Read a single stream, authorized against the caller's grant on its id. */
  getStream: proc({
    ai: {
      label: "Get trace stream",
      effect: "read",
      callAssistant: true,
      description:
        "Get one trace stream's configuration by id. Find the stream id with {{tool:tracestream.listStreams}}.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: TraceStreamIdSchema }))
    .output(TraceStreamSchema),

  /**
   * Compact id+name list for the healthcheck strategy config dropdown and future
   * pickers. `type-scoped` so a team-scoped stream manager (a grant on ANY
   * stream, or create-capability) can populate the picker without the global
   * rule - the exact fix rlac.md prescribes over `global: true` for an editor
   * helper reached by team-scoped managers.
   */
  listStreamsForPicker: proc({
    ai: {
      label: "List trace streams for picker",
      effect: "read",
      callAssistant: true,
      description:
        "List the trace streams you can access as compact { id, name } entries. Same streams as {{tool:tracestream.listStreams}} in a smaller shape.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "type" },
    accessNote: {
      summary:
        "Lists only the streams the caller can read (the global read rule minus team-private streams, or team grants); a creator-only caller gets an empty list.",
    },
  }).output(z.array(StreamForPickerSchema)),

  // ==========================================================================
  // VIEWER READS (read; scoped by the owning stream id)
  // ==========================================================================

  /** Keyset-paginated trace search over the summary rows. */
  searchTraces: proc({
    ai: {
      label: "Search traces",
      effect: "read",
      callAssistant: true,
      id: "tracestream.searchTraces",
      description:
        "Search a trace stream for individual traces in a time window, filterable by serviceName, spanName, error or ok status and duration bounds. Returns lean per-trace summaries (root service and operation, duration, span and error counts). Requires a streamId. For questions about how slow, how often or the error rate over a window, prefer {{tool:tracestream.serviceStats}}, which returns compact aggregates instead of raw rows.",
      projectResult: projectSearchTracesForModel,
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(SearchTracesSchema)
    .output(SearchTracesResultSchema),

  /** One trace's summary + its full span set (the waterfall). */
  getTrace: proc({
    ai: {
      label: "Get trace",
      effect: "read",
      callAssistant: true,
      id: "tracestream.getTraceSummary",
      description:
        "Fetch one trace's summary and its span waterfall, given a streamId and traceId (find candidates with {{tool:tracestream.searchTraces}}). Each span is reduced to its identity and shape (name, service, kind, duration, status, span and parent ids) so you can reason about the call tree and find the slow or failing span; raw attributes, events and links are omitted to keep the trace compact.",
      projectResult: projectGetTraceForModel,
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(GetTraceSchema)
    .output(GetTraceResultSchema),

  /** Windowed operation buckets for a (service, operation) selection (charts). */
  getOpBuckets: proc({
    ai: {
      label: "Get trace operation buckets",
      effect: "read",
      callAssistant: true,
      id: "tracestream.serviceStats",
      description:
        "Summarize a trace stream's operation latency and volume over a window: per-bucket span counts, error counts and latency stats (sum, min, max and p95). Filter by serviceName and spanName, and omit grain to pick minute or hour from the window width. Prefer this over {{tool:tracestream.searchTraces}} for questions about how slow, how often, the error rate or the latency trend over the last minutes or hours. Requires a streamId.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(GetOpBucketsSchema)
    .output(GetOpBucketsResultSchema),

  // ==========================================================================
  // SYSTEM LINKS (explicit stream -> catalog-system mapping; shared schemas
  // live in @checkstack/telemetry-common - see system-links.ts there)
  // ==========================================================================

  /** Systems this stream is explicitly linked to. */
  listSystemLinks: proc({
    ai: {
      label: "List trace stream system links",
      effect: "read",
      callAssistant: true,
      description:
        "List the catalog systems a trace stream is explicitly linked to, by streamId. Find systems with {{tool:catalog.listSystems}}.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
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
      label: "Set trace stream system links",
      effect: "mutate",
      description:
        "Replace the set of catalog systems a trace stream is linked to, by streamId. The list you send becomes the full set, so include the links you want to keep. You can only add systems you can read.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.manage],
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
      label: "List trace streams for system",
      effect: "read",
      callAssistant: true,
      description:
        "List the trace streams linked to one catalog system. Find the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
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
      label: "List linked trace stream statuses",
      effect: "read",
      callAssistant: true,
      description:
        "Get the newest recent important trace event per linked stream for one or more catalog systems in a single call.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "listFilter" },
  })
    .input(ListLinkedStreamStatusesSchema)
    .output(ListLinkedStreamStatusesResultSchema),

  /** Services seen in a stream (service-list + autocomplete). */
  listServices: proc({
    ai: {
      label: "List trace services",
      effect: "read",
      callAssistant: true,
      id: "tracestream.listServices",
      description:
        "List the services seen in a trace stream (given a streamId), with each service's operation cardinality and last-seen time. Use this to discover which services report traces before querying {{tool:tracestream.serviceStats}} or {{tool:tracestream.searchTraces}}.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(ListServicesSchema)
    .output(ListServicesResultSchema),

  // ==========================================================================
  // MULTI-STREAM READS (the Signals explorer). Handler-enforced authorization:
  // the handler narrows the scope to the caller's readable streams with the
  // `listFilter` read-visibility hook BEFORE it queries (pure decision +
  // behavioral test in telemetry-common `multi-stream.ts`).
  // ==========================================================================

  searchTracesAcrossStreams: proc({
    ai: {
      label: "Search traces across trace streams",
      effect: "read",
      callAssistant: true,
      id: "tracestream.searchTracesAcrossStreams",
      description:
        "Search traces across several trace streams at once: the streams linked to systemIds, explicit streamIds, or every stream you can read (at most 20 per call). Filter by serviceName, spanName, error or ok status, minDurationMs or an exact traceId within a required from/to window. Each trace names its streamId, which {{tool:tracestream.getTraceSummary}} needs.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "listFilter" },
    accessNote: MULTI_STREAM_ACCESS_NOTE,
  })
    .input(SearchTracesAcrossStreamsSchema)
    .output(SearchTracesAcrossStreamsResultSchema),

  countTracesAcrossStreams: proc({
    ai: {
      label: "Count traces across trace streams",
      effect: "read",
      callAssistant: true,
      id: "tracestream.countTracesAcrossStreams",
      description:
        "Count the traces that started over a from/to window across several trace streams in one call: the streams linked to systemIds, explicit streamIds, or every stream you can read, optionally only those of one environmentId (streams without an environment always count). Returns the total, how many contain an error (problems) and the per-stream totals. Cheap: read it before searching with {{tool:tracestream.searchTracesAcrossStreams}}.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "listFilter" },
    accessNote: MULTI_STREAM_COUNT_ACCESS_NOTE,
  })
    .input(CountAcrossStreamsSchema)
    .output(CountAcrossStreamsResultSchema),

  listServicesAcrossStreams: proc({
    ai: {
      label: "List trace services across trace streams",
      effect: "read",
      callAssistant: true,
      id: "tracestream.listServicesAcrossStreams",
      description:
        "List the services that report traces across several trace streams: the streams linked to systemIds, explicit streamIds, or every stream you can read (at most 20 per call), with the streams each service appears in. Use this to find which services a system's traces cover.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "listFilter" },
    accessNote: MULTI_STREAM_ACCESS_NOTE,
  })
    .input(StreamScopeInputSchema)
    .output(ListServicesAcrossStreamsResultSchema),

  /** Operations (span names) seen for a service (autocomplete). */
  listOperations: proc({
    ai: {
      label: "List trace operations",
      effect: "read",
      callAssistant: true,
      description:
        "List the operations (span names and kinds) seen for one service in a trace stream. Use this to pick a spanName for {{tool:tracestream.serviceStats}}. Find service names with {{tool:tracestream.listServices}}.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(ListOperationsSchema)
    .output(ListOperationsResultSchema),

  getStreamOverview: proc({
    ai: {
      label: "Get trace stream overview",
      effect: "read",
      callAssistant: true,
      description:
        "Get a trace stream's overview: 24-hour span, trace and error-trace totals, last received time and dropped-span counters. Start here for a quick state of one stream before {{tool:tracestream.serviceStats}} or {{tool:tracestream.searchTraces}}.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(GetStreamOverviewSchema)
    .output(StreamOverviewSchema),

  listImportantEvents: proc({
    ai: {
      label: "List important trace events",
      effect: "read",
      callAssistant: true,
      description:
        "List the important events of a trace stream (for example latency or error anomalies) newest first, paged with limit and cursor. Start here for what recently went wrong before searching individual traces.",
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(ListImportantEventsSchema)
    .output(ListImportantEventsResultSchema),

  /**
   * Cross-stream "jump to trace by id": returns every stream (the caller may
   * read) in which the id appears. Post-filtered by the caller's stream grants
   * via `listFilter` - the item field the filter keys on is `id` (the STREAM id).
   */
  findTraceById: proc({
    ai: {
      label: "Find trace by ID",
      effect: "read",
      callAssistant: true,
      description:
        "Look up one trace id across all trace streams you can read and return the matching trace summaries with their stream. Use this when you have a trace id from a log line or alert; then fetch the waterfall with {{tool:tracestream.getTraceSummary}}.",
      projectResult: projectFindTraceByIdForModel,
    },
    userType: "authenticated",
    access: [tracestreamAccess.read],
    instanceAccess: { by: "listFilter" },
  })
    .input(FindTraceByIdSchema)
    .output(FindTraceByIdResultSchema),
};

/**
 * Client definition for type-safe usage.
 * Frontend: `const client = usePluginClient(TracestreamApi);`
 * Backend:  `const client = rpcClient.forPlugin(TracestreamApi);`
 */
export const TracestreamApi = createClientDefinition({ plugin: pluginMetadata, contract: tracestreamContract });
