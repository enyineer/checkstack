import { createClientDefinition, proc, whenInput } from "@checkstack/common";
import { z } from "zod";
import {
  projectLogEventsForModel,
  projectMultiStreamLogEventsForModel,
  projectPatternsForModel,
  projectTraceCorrelationForModel,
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
} from "@checkstack/telemetry-common";
import {
  ListPatternAlertsResultSchema,
  ListPatternAlertsSchema,
} from "./pattern-alerts";
import { logstreamAccess, logstreamResourceTypes } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import { LogStreamIdSchema } from "./ids";
import {
  LogStreamSchema,
  CreateLogStreamSchema,
  UpdateLogStreamSchema,
  LogStreamConfigInputSchema,
  SearchEventsSchema,
  SearchEventsResultSchema,
  FindEventsByTraceIdSchema,
  FindEventsByTraceIdResultSchema,
  GetBucketsSchema,
  SeverityBucketsResultSchema,
  PatternBucketsResultSchema,
  ListPatternsSchema,
  LogPatternSchema,
  CreatePatternSchema,
  DeletePatternSchema,
  SetPatternHiddenSchema,
  TestPatternSchema,
  TestPatternResultSchema,
  MaskLineSchema,
  MaskLineResultSchema,
  ListPatternVariablesSchema,
  ListPatternVariablesResultSchema,
  ListImportantEventsSchema,
  ListImportantEventsResultSchema,
  ListServiceNamesSchema,
  ListServiceNamesResultSchema,
  StreamOverviewSchema,
  StreamForPickerSchema,
  ListStreamSummariesResultSchema,
} from "./schemas";
import {
  SearchEventsAcrossStreamsSchema,
  SearchEventsAcrossStreamsResultSchema,
  SeverityBucketsAcrossStreamsSchema,
  SeverityBucketsAcrossStreamsResultSchema,
  ListPatternsAcrossStreamsSchema,
  ListPatternsAcrossStreamsResultSchema,
} from "./multi-stream-schemas";
import {
  SetPatternMutedSchema,
  SetPatternMutedResultSchema,
} from "./pattern-mute";
import { logstreamAiTools } from "./ai-tools";

/** Whether an update of a stream says how long its data is kept. */
const changesRetention = whenInput({
  schema: z.object({
    body: z.object({ config: LogStreamConfigInputSchema.optional() }),
  }),
  is: ({ body: { config } }) =>
    [
      config?.rawRetentionDays,
      config?.minuteRetentionHours,
      config?.hourlyRetentionDays,
    ].some((value) => value !== undefined),
});

/**
 * Log stream RPC contract (oRPC contract-first). Every write proc declares
 * exactly one `instanceAccess` mode so team-scoping stays coherent with the
 * frontend gates (see `.claude/rules/rlac.md`). Streams are the only
 * team-scopable resource; events/patterns/buckets are all scoped by their
 * owning `streamId`. Push-token management is owned by the telemetry platform
 * (the `logstream.push` source type), not by this contract.
 */
export const logstreamContract = {
  // ==========================================================================
  // STREAM CRUD
  // ==========================================================================

  /** Create a stream. A team member with a create-capability grant may pass a
   * requested owning `teamId`; the middleware writes the owning-team grant for
   * the created `id`. */
  createStream: proc({
    ai: {
      label: "Create log stream",
      effect: "mutate",
      names: {
        "config.severityRules.patternOverrides.patternId": { internal: true },
      },
      description:
        "Create a log stream (a named container that log lines are ingested into). Give it a name and optional description, retention settings and an environmentId (the id of an environment that exists in the catalog, found with {{tool:catalog.listEnvironments}}; omit it to show the stream in all environments). Add an ingestion source for it with {{tool:telemetry.createSource}}.",
    },
    userType: "authenticated",
    access: [logstreamAccess.manage],
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
  })
    .input(CreateLogStreamSchema.extend({ teamId: OwningTeamIdSchema }))
    .output(LogStreamSchema),

  updateStream: proc({
    ai: {
      label: "Update log stream",
      effect: "mutate",
      names: {
        "body.config.severityRules.patternOverrides.patternId": { noun: "log pattern", read: { procedure: "listPatterns", input: { limit: 500, includeHidden: true }, args: { streamId: "id", ids: "$ids" }, label: "\"{current.template}\"" } },
      },
      // Shorter retention deletes stored data at the next cleanup.
      destructiveWhen: changesRetention,
      description:
        "Update a log stream's name, description, environment (environmentId: must be an environment that exists in the catalog, found with {{tool:catalog.listEnvironments}}; null clears it so the stream shows in all environments) or settings by id. Find the stream id with {{tool:logstream.listStreams}}.",
    },
    userType: "authenticated",
    access: [logstreamAccess.manage],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .route({ method: "PATCH" })
    .input(z.object({ id: LogStreamIdSchema, body: UpdateLogStreamSchema }))
    .output(LogStreamSchema),

  deleteStream: proc({
    ai: {
      label: "Delete log stream",
      effect: "destructive",
      description:
        "Delete a log stream by id together with all of its stored lines and patterns. This cannot be undone. Find the stream id with {{tool:logstream.listStreams}}.",
    },
    userType: "authenticated",
    access: [logstreamAccess.manage],
    instanceAccess: { by: "id", idParam: "id" },
    deletes: { resourceType: logstreamResourceTypes.stream, idParam: "id" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: LogStreamIdSchema }))
    .output(z.void()),

  /** List streams the caller may read (post-filtered by grant). */
  listStreams: proc({
    ai: {
      label: "List log streams",
      effect: "read",
      callAssistant: true,
      id: "logstream.listStreamDetails",
      description:
        "List the log streams you can read with their full configuration (retention, limits and settings). For a compact id and name list to resolve a stream name use {{tool:logstream.listStreams}}; for activity per stream use {{tool:logstream.listStreamSummaries}}.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "listFilter" },
  }).output(z.object({ streams: z.array(LogStreamSchema) })),

  /**
   * Batch row data for the streams-list page: per readable stream, last
   * activity + last-24h error/warn counts + pattern count, in ONE set-based
   * batch (avoids a per-row N+1 on the list). Post-filtered by grant on each
   * summary's `id` (the stream id) via `listFilter`.
   */
  listStreamSummaries: proc({
    ai: {
      label: "List log stream summaries",
      effect: "read",
      callAssistant: true,
      description:
        "List every log stream you can read with last activity, error and warning counts for the last 24 hours and the pattern count. Use this for a quick health overview across streams before searching raw lines.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "listFilter" },
  }).output(ListStreamSummariesResultSchema),

  /** Read a single stream, authorized against the caller's grant on its id. */
  getStream: proc({
    ai: {
      label: "Get log stream",
      effect: "read",
      callAssistant: true,
      description:
        "Get one log stream's configuration by id. Find the stream id with {{tool:logstream.listStreams}}.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: LogStreamIdSchema }))
    .output(LogStreamSchema),

  /**
   * Compact id+name list for the healthcheck strategy config dropdown and
   * future pickers. `type-scoped` so a team-scoped stream manager (a grant on
   * ANY stream, or create-capability) can populate the picker without the
   * global rule - the exact fix rlac.md prescribes over `global: true` for an
   * editor helper reached by team-scoped managers.
   */
  listStreamsForPicker: proc({
    ai: {
      label: "List log streams for picker",
      effect: "read",
      callAssistant: true,
      id: "logstream.listStreams",
      description:
        "List the log streams you can access as compact { id, name } entries. Use this first to resolve a stream name to the streamId that {{tool:logstream.searchLogs}} and {{tool:logstream.severityStats}} require.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "type" },
    accessNote: {
      summary:
        "Lists only the streams the caller can read (the global read rule minus team-private streams, or team grants); a creator-only caller gets an empty list.",
    },
  }).output(z.array(StreamForPickerSchema)),

  // ==========================================================================
  // SYSTEM LINKS (explicit stream -> catalog-system mapping; shared schemas
  // live in @checkstack/telemetry-common - see system-links.ts there)
  // ==========================================================================

  /** Systems this stream is explicitly linked to. */
  listSystemLinks: proc({
    ai: {
      label: "List log stream system links",
      effect: "read",
      callAssistant: true,
      description:
        "List the catalog systems a log stream is explicitly linked to, by streamId. Find systems with {{tool:catalog.listSystems}}.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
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
      label: "Set log stream system links",
      effect: "mutate",
      description:
        "Replace the set of catalog systems a log stream is linked to, by streamId. The list you send becomes the full set, so include the links you want to keep. You can only add systems you can read.",
    },
    userType: "authenticated",
    access: [logstreamAccess.manage],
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
      label: "List log streams for system",
      effect: "read",
      callAssistant: true,
      description:
        "List the log streams linked to one catalog system. Find the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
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
      label: "List linked log stream statuses",
      effect: "read",
      callAssistant: true,
      description:
        "Get the newest recent important log event per linked stream for one or more catalog systems in a single call. Use this to see whether the logs of some systems show warnings or errors right now.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "listFilter" },
  })
    .input(ListLinkedStreamStatusesSchema)
    .output(ListLinkedStreamStatusesResultSchema),

  /**
   * Distinct `service.name` resource values observed in the stream's stored
   * events (bounded, newest-biased) - the suggestion source for the
   * system-link editor. Suggestions are never auto-applied.
   */
  listServiceNames: proc({
    ai: {
      label: "List log service names",
      effect: "read",
      callAssistant: true,
      description:
        "List the distinct service names found in a log stream's stored lines, by streamId. Use this to pick a service name when linking a stream to a system.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(ListServiceNamesSchema)
    .output(ListServiceNamesResultSchema),

  // ==========================================================================
  // VIEWER READS (read; scoped by the owning stream id)
  // ==========================================================================

  searchEvents: proc({
    ai: {
      label: "Search log events",
      effect: "read",
      callAssistant: true,
      id: "logstream.searchLogs",
      description:
        "Search a log stream's raw lines by streamId, filtering by text (substring), severityBands, patternId, traceId and a from/to time window. Keep limit small because each line is a row. Resolve a stream name to its id with {{tool:logstream.listStreams}} first. For questions about how often, how many errors or volume over a window, prefer {{tool:logstream.severityStats}}, which returns compact counts instead of raw lines.",
      projectResult: projectLogEventsForModel,
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(SearchEventsSchema)
    .output(SearchEventsResultSchema),

  /**
   * Cross-stream "which logs belong to this trace" lookup (no stream id in
   * the input): returns per-stream match groups, post-filtered to the
   * caller's readable streams via `listFilter` (each match's `id` IS the stream
   * id). Powers the trace-view correlations panel.
   */
  findEventsByTraceId: proc({
    ai: {
      label: "Find log events by trace ID",
      effect: "read",
      callAssistant: true,
      description:
        "Find the log lines that belong to one trace id across all streams you can read, within a required from/to window (use the trace's time range, padded). Returns up to limitPerStream lines per matching stream; keep it small. Find trace ids with {{tool:tracestream.searchTraces}}.",
      projectResult: projectTraceCorrelationForModel,
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "listFilter" },
  })
    .input(FindEventsByTraceIdSchema)
    .output(FindEventsByTraceIdResultSchema),

  getSeverityBuckets: proc({
    ai: {
      label: "Get log severity buckets",
      effect: "read",
      callAssistant: true,
      id: "logstream.severityStats",
      description:
        "Summarize a log stream's volume over a from/to window as per-bucket counts by severity band (trace, debug, info, warn, error, fatal). Prefer this over {{tool:logstream.searchLogs}} for questions about how many errors, how much log volume or the error trend over the last hours or days, because it returns compact aggregates rather than raw rows. Resolve a stream name to its id with {{tool:logstream.listStreams}} first.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(GetBucketsSchema)
    .output(SeverityBucketsResultSchema),

  getPatternBuckets: proc({
    ai: {
      label: "Get log pattern buckets",
      effect: "read",
      callAssistant: true,
      description:
        "Summarize a log stream's volume over a from/to window as per-bucket counts by pattern. Use this to see which log patterns dominate or spike, before reading raw lines with {{tool:logstream.searchLogs}}. Resolve the streamId with {{tool:logstream.listStreams}}.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(GetBucketsSchema)
    .output(PatternBucketsResultSchema),

  listPatterns: proc({
    ai: {
      label: "List log patterns",
      effect: "read",
      callAssistant: true,
      description:
        "List the log patterns (message templates) mined or authored for a log stream, with occurrence counts, worst severity and a sample line. Use this to understand what kinds of messages a stream contains instead of reading raw lines. Hidden patterns are excluded unless includeHidden is set.",
      projectResult: projectPatternsForModel,
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(ListPatternsSchema)
    .output(z.array(LogPatternSchema)),

  /**
   * The health checks that already alert on one pattern ("Alert when this
   * pattern appears"). Server-side lookup through the CALLER's own health-check
   * read access, so only checks the caller may open are returned.
   */
  listPatternAlerts: proc({
    ai: {
      label: "List log pattern alerts",
      effect: "read",
      callAssistant: true,
      description:
        "List the health checks that already alert on one log pattern of a stream (a logstream check with a pattern-occurrence collector on that pattern). Use it before proposing a log-pattern alert so you do not create a duplicate. Find the ids with {{tool:logstream.listStreams}} and {{tool:logstream.listPatterns}}.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
    accessNote: {
      summary:
        "only health checks the caller may read are listed: the lookup runs as the caller against health-check read access.",
    },
  })
    .input(ListPatternAlertsSchema)
    .output(ListPatternAlertsResultSchema),

  // ==========================================================================
  // MULTI-STREAM READS (the Signals explorer). Handler-enforced authorization:
  // the handler narrows the scope to the caller's readable streams with the
  // `listFilter` read-visibility hook BEFORE it queries (pure decision +
  // behavioral test in telemetry-common `multi-stream.ts`); the middleware
  // still post-filters the returned `streams` list.
  // ==========================================================================

  searchEventsAcrossStreams: proc({
    ai: {
      label: "Search log events across log streams",
      effect: "read",
      callAssistant: true,
      id: "logstream.searchLogsAcrossStreams",
      description:
        "Search raw log lines across several log streams at once: the streams linked to systemIds, explicit streamIds, or every stream you can read (at most 20 per call). Filter by text, severityBands, patternId, traceId and a required from/to window; results are newest first and each line names its streamId. Keep limit small. For counts prefer {{tool:logstream.severityStatsAcrossStreams}}.",
      projectResult: projectMultiStreamLogEventsForModel,
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "listFilter" },
    accessNote: MULTI_STREAM_ACCESS_NOTE,
  })
    .input(SearchEventsAcrossStreamsSchema)
    .output(SearchEventsAcrossStreamsResultSchema),

  getSeverityBucketsAcrossStreams: proc({
    ai: {
      label: "Get log severity buckets across log streams",
      effect: "read",
      callAssistant: true,
      id: "logstream.severityStatsAcrossStreams",
      description:
        "Summarize log volume by severity band over a from/to window, summed across several log streams: the streams linked to systemIds, explicit streamIds, or every stream you can read (at most 20 per call). Use this to see whether a system's logs show errors right now without picking a stream first.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "listFilter" },
    accessNote: MULTI_STREAM_ACCESS_NOTE,
  })
    .input(SeverityBucketsAcrossStreamsSchema)
    .output(SeverityBucketsAcrossStreamsResultSchema),

  countLogsAcrossStreams: proc({
    ai: {
      label: "Count logs across log streams",
      effect: "read",
      callAssistant: true,
      id: "logstream.countLogsAcrossStreams",
      description:
        "Count the log lines received over a from/to window across several log streams in one call: the streams linked to systemIds, explicit streamIds, or every stream you can read, optionally only those of one environmentId (streams without an environment always count). Returns the total, how many were error or fatal lines (problems) and the per-stream totals. Cheap: read it before searching raw lines with {{tool:logstream.searchLogsAcrossStreams}}.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "listFilter" },
    accessNote: MULTI_STREAM_COUNT_ACCESS_NOTE,
  })
    .input(CountAcrossStreamsSchema)
    .output(CountAcrossStreamsResultSchema),

  listPatternsAcrossStreams: proc({
    ai: {
      label: "List log patterns across log streams",
      effect: "read",
      callAssistant: true,
      id: "logstream.listPatternsAcrossStreams",
      description:
        "List the noisiest log patterns (message templates) across several log streams, by volume: the streams linked to systemIds, explicit streamIds, or every stream you can read (at most 20 per call). Each pattern names its streamId, worst severity and a sample line. Optionally restrict to severity bands.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "listFilter" },
    accessNote: MULTI_STREAM_ACCESS_NOTE,
  })
    .input(ListPatternsAcrossStreamsSchema)
    .output(ListPatternsAcrossStreamsResultSchema),

  // ==========================================================================
  // CUSTOM PATTERNS (author up front; manage-gated on the owning stream)
  // ==========================================================================

  /**
   * Create a user-authored pattern. Gated by `manage` on the owning stream
   * (same mode as token mint). The handler derives
   * `patternId = sha256(streamId + template)`, stores `origin: 'user'`, and
   * returns a 409-style conflict if that id already exists.
   */
  createPattern: proc({
    ai: {
      label: "Create log pattern",
      effect: "mutate",
      description:
        "Create a user-authored log pattern (a message template with wildcards) on a stream. Matching lines are then grouped under it. The pattern exists immediately, even if no line has matched yet, so use this to alert on an error that has not happened yet: create the pattern, then reference the returned id as patternId in a pattern-occurrence health check. Build the template with {{tool:logstream.maskLine}} and check it with {{tool:logstream.testPattern}} first.",
    },
    userType: "authenticated",
    access: [logstreamAccess.manage],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(CreatePatternSchema)
    .output(LogPatternSchema),

  /**
   * Delete a user-authored pattern. Gated by `manage` on the owning stream.
   * ONLY `origin: 'user'` patterns may be deleted; a `mined` pattern id is
   * rejected (mined patterns are owned by the Drain engine, not the user).
   */
  deletePattern: proc({
    ai: {
      label: "Delete log pattern",
      effect: "destructive",
      names: {
        patternId: { noun: "log pattern", read: { procedure: "listPatterns", input: { limit: 500, includeHidden: true }, args: { streamId: "streamId", ids: "$ids" }, label: "\"{current.template}\"" } },
      },
      description:
        "Delete a user-authored log pattern from a stream. Mined patterns cannot be deleted; hide them with {{tool:logstream.setPatternHidden}} instead. Find pattern ids with {{tool:logstream.listPatterns}}.",
    },
    userType: "authenticated",
    access: [logstreamAccess.manage],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .route({ method: "DELETE" })
    .input(DeletePatternSchema)
    .output(z.void()),

  /**
   * Hide or unhide a pattern (mined or user-authored). Gated by `manage` on
   * the owning stream. A hidden pattern keeps counting in every aggregate but
   * stops persisting raw lines and leaves the default pattern listings; it can
   * be unhidden at any time from the Patterns tab.
   */
  setPatternHidden: proc({
    ai: {
      label: "Hide or show log pattern",
      effect: "mutate",
      names: {
        patternId: { noun: "log pattern", read: { procedure: "listPatterns", input: { limit: 500, includeHidden: true }, args: { streamId: "streamId", ids: "$ids" }, label: "\"{current.template}\"" } },
      },
      description:
        "Hide or unhide a log pattern. A hidden pattern still counts in aggregates but its raw lines are no longer stored and it leaves the default listings. Find pattern ids with {{tool:logstream.listPatterns}}.",
    },
    userType: "authenticated",
    access: [logstreamAccess.manage],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(SetPatternHiddenSchema)
    .output(LogPatternSchema),

  /**
   * Mute or unmute a pattern (mined or user-authored) for alerting. Gated by
   * `operate` on the owning stream (a team grant gives it at manage level);
   * hiding stays `manage` because it stops persisting raw lines. A muted pattern is
   * still stored, counted and listed, but its lines stop counting toward the
   * stream-wide alerting signals (window-metrics severity counts and error
   * rate, error-spike events, the error-triggered fast-path evaluation).
   * Records who muted it, when, an optional reason and an optional expiry.
   * Forward-only: already-recorded counts are never rewritten.
   */
  setPatternMuted: proc({
    docs: {
      summary: "Mute or unmute a log pattern for alerting",
      description: "A muted pattern is still stored, counted and listed, but its lines stop counting toward the stream-wide alerting signals (severity counts, error rate, error-spike events and the error-triggered evaluation).",
      sideEffects: [
        "Records who muted it, when, an optional reason and an optional expiry.",
      ],
      notes: [
        "Forward-only: counts already recorded are never rewritten.",
        "Needs operate on the stream, which is lower than the manage level that hiding a pattern requires.",
      ],
      idempotent: true,
    },
    ai: { handTool: logstreamAiTools.setPatternMuted },
    operationType: "mutation",
    userType: "authenticated",
    access: [logstreamAccess.operate],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(SetPatternMutedSchema)
    .output(SetPatternMutedResultSchema),

  /**
   * Dry-run a candidate template against the newest raw lines (read-gated on the
   * stream, like `listPatterns`). Runs the SAME matcher the ingest path uses and
   * returns the match count plus up to 3 matched samples for the live preview.
   */
  testPattern: proc({
    ai: {
      label: "Test log pattern",
      effect: "read",
      description:
        "Dry-run a candidate pattern template against the newest raw lines of a stream and return the match count plus up to three sample lines. Persists nothing; use it before {{tool:logstream.createPattern}}. A match count of 0 is expected for a message that has not happened yet.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(TestPatternSchema)
    .output(TestPatternResultSchema),

  /**
   * Mask a raw log line into its Drain template, so the pattern builder can seed
   * its chips from a pasted line in the EXACT backend mask space (a browser
   * re-implementation of the masker would drift). Read-gated on the stream, same
   * mode as `testPattern`.
   */
  maskLine: proc({
    ai: {
      label: "Mask log line",
      effect: "read",
      callAssistant: true,
      description:
        "Convert one raw log line into its pattern template (variable parts replaced by wildcards) using the same masking as ingestion. The line can be hypothetical, such as an error you expect but have not seen. Persists nothing; use it to seed a template for {{tool:logstream.createPattern}}.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(MaskLineSchema)
    .output(MaskLineResultSchema),

  /**
   * Per-`<*>`-position recent-sample summary for a pattern, driving the
   * pattern-metric collector's variable picker. Read-gated on the stream (same
   * mode as `listPatterns`), so a team-scoped stream reader configuring a check
   * can populate the picker.
   */
  listPatternVariables: proc({
    ai: {
      label: "List log pattern variables",
      effect: "read",
      callAssistant: true,
      description:
        "Summarize recent sample values for each wildcard position of one pattern. Use this to pick which variable a health check should extract. Find pattern ids with {{tool:logstream.listPatterns}}.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(ListPatternVariablesSchema)
    .output(ListPatternVariablesResultSchema),

  listImportantEvents: proc({
    ai: {
      label: "List important log events",
      effect: "read",
      callAssistant: true,
      description:
        "List the important events of a log stream (for example error spikes and new patterns) newest first, paged with limit and cursor. Start here for what recently went wrong in a stream before searching raw lines.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(ListImportantEventsSchema)
    .output(ListImportantEventsResultSchema),

  getStreamOverview: proc({
    ai: {
      label: "Get log stream overview",
      effect: "read",
      callAssistant: true,
      description:
        "Get a log stream's overview: 24-hour totals by severity, last received time and dropped-line counters. Start here for a quick state of one stream before drilling into {{tool:logstream.severityStats}} or {{tool:logstream.searchLogs}}.",
    },
    userType: "authenticated",
    access: [logstreamAccess.read],
    instanceAccess: { by: "id", idParam: "streamId" },
  })
    .input(z.object({ streamId: LogStreamIdSchema }))
    .output(StreamOverviewSchema),
};

/**
 * Client definition for type-safe usage.
 * Frontend: `const client = usePluginClient(LogstreamApi);`
 * Backend:  `const client = rpcClient.forPlugin(LogstreamApi);`
 */
export const LogstreamApi = createClientDefinition({ plugin: pluginMetadata, contract: logstreamContract });
