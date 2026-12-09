/**
 * Multi-stream reads: the shared scope shape and authorization decision every
 * stream plugin (logstream / metricstream / tracestream) uses for its
 * `*AcrossStreams` procedures, which power the Signals explorer.
 *
 * The caller names a SCOPE (explicit `streamIds`, the streams linked to
 * `systemIds`, or nothing = every stream), and the handler narrows it to the
 * streams the caller may READ before it queries anything. No declarative
 * `instanceAccess` mode can pre-filter an id array for a READ (`bulkManage` is
 * for writes), so the decision is handler-enforced (see `.claude/rules/rlac.md`):
 * it lives in the PURE {@link decideStreamReadScope} below, pinned by
 * `multi-stream.test.ts` for a global-rule holder, a team-grant holder, a caller
 * with neither, and a service. Each procedure declares
 * `instanceAccess: { listKey: "streams" }`: the middleware supplies the
 * `filterReadableIds` hook the decision uses (the exact verdict the list
 * post-filter makes) and still post-filters the returned `streams` list.
 */

import { z } from "zod";
import { ResourceIdSchema } from "@checkstack/common";

/** Max streams one multi-stream read covers. Wider scopes are truncated. */
export const MAX_SCOPED_STREAMS = 20;

/**
 * Max streams a COUNT read covers. Counts are one set-based query over every
 * readable stream, so they take far more streams than a row read.
 */
export const MAX_COUNTED_STREAMS = 500;

/** Max ids a caller may name in `streamIds` / `systemIds`. */
export const MAX_SCOPE_IDS = 50;

/** The `listKey` every multi-stream read declares (the output's stream list). */
export const STREAM_SCOPE_LIST_KEY = "streams";

/** Which streams a multi-stream read covers. Both empty = every stream. */
export const StreamScopeInputSchema = z.object({
  streamIds: z
    .array(ResourceIdSchema)
    .max(MAX_SCOPE_IDS)
    .optional()
    .describe("Only these streams. Omit for every stream you can read."),
  systemIds: z
    .array(ResourceIdSchema)
    .max(MAX_SCOPE_IDS)
    .optional()
    .describe(
      "Only streams linked to these catalog systems (combined with streamIds when both are set).",
    ),
  environmentId: ResourceIdSchema.optional()
    .describe(
      "Id of a catalog environment (find ids with the catalog's list environments tool). Only streams of this environment, plus streams with no environment (those are always included). Omit for all environments.",
    ),
});
export type StreamScopeInput = z.infer<typeof StreamScopeInputSchema>;

/** One stream a multi-stream read covered. `id` is the listKey field. */
export const ScopedStreamSchema = z.object({
  id: z.string(),
  name: z.string(),
});
export type ScopedStream = z.infer<typeof ScopedStreamSchema>;

/**
 * A stream a scope can resolve to: the display fields plus the environment the
 * stream belongs to (`null`/absent = no environment, shown in every one).
 */
export interface ScopeCandidateStream extends ScopedStream {
  environmentId?: string | null;
}

/**
 * Whether a stream is visible under the selected environment: every stream when
 * none is selected, otherwise the streams of that environment plus the streams
 * with no environment (they are never hidden by the environment filter).
 */
export function streamMatchesEnvironment({
  streamEnvironmentId,
  selectedEnvironmentId,
}: {
  streamEnvironmentId: string | null | undefined;
  selectedEnvironmentId: string | undefined;
}): boolean {
  if (selectedEnvironmentId === undefined) return true;
  if (streamEnvironmentId === null || streamEnvironmentId === undefined) {
    return true;
  }
  return streamEnvironmentId === selectedEnvironmentId;
}

/**
 * The streams visible under the selected environment (see
 * {@link streamMatchesEnvironment}); every stream when none is selected.
 */
export function filterStreamsByEnvironment<
  T extends { environmentId?: string | null | undefined },
>({
  streams,
  environmentId,
}: {
  streams: readonly T[];
  environmentId: string | undefined;
}): T[] {
  return streams.filter((stream) =>
    streamMatchesEnvironment({
      streamEnvironmentId: stream.environmentId,
      selectedEnvironmentId: environmentId,
    }),
  );
}

/** The scope part of every multi-stream result. */
export const StreamScopeResultSchema = z.object({
  /** The streams the read covered (readable, at most {@link MAX_SCOPED_STREAMS}). */
  streams: z.array(ScopedStreamSchema),
  /** Explicitly requested stream ids the caller may not read. */
  deniedStreamIds: z.array(z.string()),
  /** True when more readable streams matched than one read covers. */
  truncated: z.boolean(),
});
export type StreamScopeResult = z.infer<typeof StreamScopeResultSchema>;

/** One stream's share of a count read. */
export const StreamCountEntrySchema = z.object({
  streamId: z.string(),
  count: z.number(),
});
export type StreamCountEntry = z.infer<typeof StreamCountEntrySchema>;

/**
 * Input of every `count*AcrossStreams` read: the shared scope plus the time
 * range the Signals tab shows.
 */
export const CountAcrossStreamsSchema = StreamScopeInputSchema.extend({
  from: z.coerce.date(),
  to: z.coerce.date(),
});
export type CountAcrossStreams = z.infer<typeof CountAcrossStreamsSchema>;

/**
 * Result of a count read. `total` is what the tab shows (log lines, metric
 * series or traces, see each plugin); `problems` is the subset worth a red
 * badge (error lines, error traces) and absent for kinds with no such notion.
 */
export const CountAcrossStreamsResultSchema = StreamScopeResultSchema.extend({
  total: z.number(),
  problems: z.number().optional(),
  /** Per-stream totals of the covered streams (zero-count streams omitted). */
  byStream: z.array(StreamCountEntrySchema),
});
export type CountAcrossStreamsResult = z.infer<
  typeof CountAcrossStreamsResultSchema
>;

/** Who is reading, as far as the stream-scope decision is concerned. */
export type StreamReadPrincipal =
  | { kind: "service" }
  | {
      kind: "caller";
      /**
       * The middleware's `listKey` read-visibility hook (global rule, team
       * grants, private objects, anonymous visibility). Undefined = the hook
       * was not provided, which fails CLOSED.
       */
      filterReadableIds:
        | ((params: { ids: string[] }) => Promise<string[]>)
        | undefined;
    };

/** The structural slice of the RPC context the principal is derived from. */
export interface StreamReadContext {
  user?: { type: string };
  listAccess?: Record<
    string,
    { filterReadableIds: (params: { ids: string[] }) => Promise<string[]> }
  >;
}

/** Derive the principal from the RPC context of a `listKey: "streams"` proc. */
export function streamReadPrincipalFromContext({
  context,
}: {
  context: StreamReadContext;
}): StreamReadPrincipal {
  if (context.user?.type === "service") return { kind: "service" };
  return {
    kind: "caller",
    filterReadableIds:
      context.listAccess?.[STREAM_SCOPE_LIST_KEY]?.filterReadableIds,
  };
}

/** The outcome of {@link decideStreamReadScope}. */
export interface StreamReadScopeDecision {
  /** Readable candidates, in candidate order, capped at `max`. */
  authorizedIds: string[];
  /** Explicitly requested ids the caller may not read. */
  deniedIds: string[];
  truncated: boolean;
}

/**
 * Decide which streams a multi-stream read may touch.
 *
 * - A service (S2S) caller is trusted: every candidate.
 * - A user / application / anonymous caller gets exactly the candidates the
 *   read-visibility hook returns: all of them with the global read rule, the
 *   granted ones with team grants, none otherwise. A missing hook fails closed.
 *
 * `candidateIds` are the existing streams the scope resolved to (in display
 * order); `explicitIds` are the ids the caller named. Only explicit ids are
 * reported as denied: a scope like "all streams" silently omits what the
 * caller cannot see, so it never reveals that a stream exists.
 */
export async function decideStreamReadScope({
  principal,
  candidateIds,
  explicitIds,
  max = MAX_SCOPED_STREAMS,
}: {
  principal: StreamReadPrincipal;
  candidateIds: readonly string[];
  explicitIds: readonly string[];
  max?: number;
}): Promise<StreamReadScopeDecision> {
  const unique = [...new Set(candidateIds)];
  let readable: ReadonlySet<string>;
  if (principal.kind === "service") {
    readable = new Set(unique);
  } else if (principal.filterReadableIds === undefined || unique.length === 0) {
    readable = new Set();
  } else {
    readable = new Set(await principal.filterReadableIds({ ids: unique }));
  }
  const allowed = unique.filter((id) => readable.has(id));
  const deniedIds = [...new Set(explicitIds)].filter((id) => !readable.has(id));
  return {
    authorizedIds: allowed.slice(0, max),
    deniedIds,
    truncated: allowed.length > max,
  };
}

/**
 * Resolve a scope to candidate stream ids, given the streams that exist (in
 * display order) and the stream -> system links. Pure; each backend loads the
 * two inputs from its own tables.
 */
export function resolveStreamScopeCandidates({
  scope,
  streams,
  links,
}: {
  scope: StreamScopeInput;
  /** Every existing stream, in display order. */
  streams: readonly ScopeCandidateStream[];
  /** Stream -> system links for the requested systems (may hold others). */
  links: readonly { streamId: string; systemId: string }[];
}): ScopedStream[] {
  const wantedStreams =
    scope.streamIds && scope.streamIds.length > 0
      ? new Set(scope.streamIds)
      : undefined;
  let linked: Set<string> | undefined;
  if (scope.systemIds && scope.systemIds.length > 0) {
    const systems = new Set(scope.systemIds);
    linked = new Set(
      links.filter((l) => systems.has(l.systemId)).map((l) => l.streamId),
    );
  }
  return streams
    .filter(
      (s) =>
        (wantedStreams === undefined || wantedStreams.has(s.id)) &&
        (linked === undefined || linked.has(s.id)) &&
        streamMatchesEnvironment({
          streamEnvironmentId: s.environmentId,
          selectedEnvironmentId: scope.environmentId,
        }),
    )
    .map((s) => ({ id: s.id, name: s.name }));
}

/**
 * The handler-enforced note every multi-stream read carries in its contract
 * `meta.accessNote` (rendered into the API docs). It states exactly what
 * `multi-stream.test.ts` pins.
 */
export const MULTI_STREAM_ACCESS_NOTE = {
  summary:
    "the handler narrows the requested scope to the streams you can READ " +
    "(the global read rule covers every stream, a team grant covers the " +
    "granted streams, neither covers none) before querying; explicitly " +
    "requested streams you cannot read are returned in deniedStreamIds, " +
    "and at most 20 streams are read per call. With environmentId set, only " +
    "streams of that environment or with no environment are considered.",
} as const;

/** Note of the count reads: same narrowing, but up to 500 streams are counted. */
export const MULTI_STREAM_COUNT_ACCESS_NOTE = {
  summary:
    "the handler narrows the requested scope to the streams you can READ " +
    "(the global read rule covers every stream, a team grant covers the " +
    "granted streams, neither covers none) before counting; explicitly " +
    "requested streams you cannot read are returned in deniedStreamIds, " +
    "and at most 500 streams are counted per call. With environmentId set, " +
    "only streams of that environment or with no environment are counted.",
} as const;

/** The authorized scope a multi-stream handler queries, plus its result part. */
export interface AuthorizedStreamScope extends StreamScopeResult {
  /** The stream ids to query (readable, capped). Empty = query nothing. */
  streamIds: string[];
}

/**
 * The full handler-side flow: load the scope's candidate streams (the
 * backend's own tables), run {@link decideStreamReadScope} for the caller, and
 * return the ids to query together with the result's scope fields.
 */
export async function authorizeStreamScope({
  context,
  scope,
  loadCandidates,
  max,
}: {
  context: StreamReadContext;
  scope: StreamScopeInput;
  /** Streams one read covers; defaults to {@link MAX_SCOPED_STREAMS}. */
  max?: number;
  /** Existing streams the scope resolves to, in display order. */
  loadCandidates: (scope: StreamScopeInput) => Promise<ScopedStream[]>;
}): Promise<AuthorizedStreamScope> {
  const candidates = await loadCandidates(scope);
  const decision = await decideStreamReadScope({
    principal: streamReadPrincipalFromContext({ context }),
    candidateIds: candidates.map((c) => c.id),
    explicitIds: scope.streamIds ?? [],
    ...(max === undefined ? {} : { max }),
  });
  const byId = new Map(candidates.map((c) => [c.id, c]));
  return {
    streamIds: decision.authorizedIds,
    streams: decision.authorizedIds.flatMap((id) => {
      const stream = byId.get(id);
      return stream ? [stream] : [];
    }),
    deniedStreamIds: decision.deniedIds,
    truncated: decision.truncated,
  };
}

/** The result-side scope fields of an {@link AuthorizedStreamScope}. */
export function scopeResult(scope: AuthorizedStreamScope): StreamScopeResult {
  return {
    streams: scope.streams,
    deniedStreamIds: scope.deniedStreamIds,
    truncated: scope.truncated,
  };
}
