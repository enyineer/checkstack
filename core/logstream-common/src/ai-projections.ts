import { unknownName } from "@checkstack/common";
import { z } from "zod";
import { SeverityBandSchema } from "./schemas";

/**
 * Model-facing lean shape for the `logstream.searchLogs` projection (see
 * the contract `ai.projectResult`). The chat/MCP
 * read-loop still re-enters the real `searchEvents` procedure as the principal
 * and gets the FULL output (authz + audit unchanged); this mapper only trims the
 * shape that enters the model's context window.
 *
 * A raw `log_events` row carries unbounded `attributes`/`resource` jsonb, a full
 * (up to 32 KB) body, and several opaque ids the model only echoes back. For the
 * "what errors happened / find lines matching X" questions searchLogs answers,
 * the model needs WHEN, HOW SEVERE, the (clamped) MESSAGE, and the correlation
 * handles (patternId / traceId) - nothing else.
 */

/** Max body characters kept per line in the lean projection. */
const MAX_BODY_CHARS = 300;

/** A stored event as `searchEvents` returns it (only the fields we read). */
const EventShape = z.object({
  ts: z.union([z.date(), z.string()]),
  band: SeverityBandSchema,
  severityText: z.string().nullable().optional(),
  body: z.string(),
  patternId: z.string().nullable().optional(),
  traceId: z.string().nullable().optional(),
});

const SearchResultShape = z.object({
  events: z.array(EventShape),
});

/** Compact log line: time + band + (clamped) body + correlation handles. */
export interface LeanLogEvent {
  ts: string;
  band: z.infer<typeof SeverityBandSchema>;
  severityText?: string;
  body: string;
  /** Set only when the clamp actually truncated the body. */
  truncated?: boolean;
  patternId?: string;
  traceId?: string;
}

/**
 * Project a `searchEvents` result into the lean per-line shape. Defensive: if
 * the output does not match the expected shape (a future schema change), it is
 * returned unchanged - the generic clamp is the backstop, so a mismatch never
 * crashes the read, it just sends the full shape.
 */
export function projectLogEventsForModel(output: unknown): unknown {
  const parsed = SearchResultShape.safeParse(output);
  if (!parsed.success) return output;
  const events: LeanLogEvent[] = parsed.data.events.map((e) => {
    const clampedBody = e.body.slice(0, MAX_BODY_CHARS);
    return {
      ts: e.ts instanceof Date ? e.ts.toISOString() : e.ts,
      band: e.band,
      ...(e.severityText ? { severityText: e.severityText } : {}),
      body: clampedBody,
      ...(clampedBody.length < e.body.length ? { truncated: true } : {}),
      ...(e.patternId ? { patternId: e.patternId } : {}),
      ...(e.traceId ? { traceId: e.traceId } : {}),
    };
  });
  // `returned` makes the page size explicit so the model knows how much of the
  // window it actually saw without counting the array (the cursor is dropped -
  // it is an opaque handle the model cannot usefully act on).
  return { events, returned: events.length };
}

/** A pattern as `listPatterns` returns it (only the fields we read). */
const PatternShape = z.object({
  id: z.string(),
  template: z.string(),
  totalCount: z.number(),
  band: SeverityBandSchema,
  origin: z.string(),
  hidden: z.boolean(),
  lastSeenAt: z.union([z.date(), z.string()]),
  mute: z
    .object({
      mutedAt: z.union([z.date(), z.string()]),
      mutedBy: z.object({ id: z.string(), name: z.string().optional() }),
      reason: z.string().nullable(),
      until: z.union([z.date(), z.string()]).nullable(),
    })
    .nullable(),
});

/** Max template characters kept per pattern in the lean projection. */
const MAX_TEMPLATE_CHARS = 300;

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : value;

/** Compact pattern: identity, template, volume, severity and mute state. */
export interface LeanLogPattern {
  id: string;
  template: string;
  totalCount: number;
  band: z.infer<typeof SeverityBandSchema>;
  origin: string;
  lastSeenAt: string;
  hidden?: true;
  mute?: {
    mutedAt: string;
    mutedBy: string;
    reason?: string;
    until?: string;
  };
}

/**
 * Project a `listPatterns` result into the lean per-pattern shape for the
 * `logstream.listPatterns` tool: drops the (up to 2 KB) `sampleBody` and
 * internal fields, clamps the template, and flattens the mute record to what a
 * "what is muted, by whom, why, until when" answer needs. Defensive like
 * {@link projectLogEventsForModel}: an unexpected shape passes through.
 */
export function projectPatternsForModel(output: unknown): unknown {
  const parsed = z.array(PatternShape).safeParse(output);
  if (!parsed.success) return output;
  const patterns: LeanLogPattern[] = parsed.data.map((p) => ({
    id: p.id,
    template: p.template.slice(0, MAX_TEMPLATE_CHARS),
    totalCount: p.totalCount,
    band: p.band,
    origin: p.origin,
    lastSeenAt: toIso(p.lastSeenAt),
    ...(p.hidden ? { hidden: true as const } : {}),
    ...(p.mute
      ? {
          mute: {
            mutedAt: toIso(p.mute.mutedAt),
            mutedBy: p.mute.mutedBy.name ?? unknownName({ thing: "user" }),
            ...(p.mute.reason ? { reason: p.mute.reason } : {}),
            ...(p.mute.until ? { until: toIso(p.mute.until) } : {}),
          },
        }
      : {}),
  }));
  return { patterns, returned: patterns.length };
}

// ===========================================================================
// findEventsByTraceId: per-stream groups of lean lines
// ===========================================================================

const TraceCorrelationShape = z.object({
  matches: z.array(
    z.object({
      id: z.string(),
      streamName: z.string(),
      events: z.array(EventShape),
    }),
  ),
});

/** Project cross-stream trace correlation into lean lines per stream. */
export function projectTraceCorrelationForModel(output: unknown): unknown {
  const parsed = TraceCorrelationShape.safeParse(output);
  if (!parsed.success) return output;
  return {
    matches: parsed.data.matches.map((m) => {
      const projected = projectLogEventsForModel({ events: m.events }) as {
        events: LeanLogEvent[];
      };
      return {
        streamId: m.id,
        streamName: m.streamName,
        events: projected.events,
      };
    }),
  };
}

const MultiStreamSearchShape = z.object({
  events: z.array(z.object({ streamId: z.string() }).passthrough()),
  streams: z.array(z.object({ id: z.string(), name: z.string() })),
  deniedStreamIds: z.array(z.string()),
  truncated: z.boolean(),
});

/**
 * Project a `searchEventsAcrossStreams` result: the lean per-line shape of
 * {@link projectLogEventsForModel} plus each line's `streamId`, and the scope
 * the read covered (stream names, denied ids, truncation) so the model can
 * tell which streams it actually saw. Defensive like the single-stream mapper.
 */
export function projectMultiStreamLogEventsForModel(output: unknown): unknown {
  const parsed = MultiStreamSearchShape.safeParse(output);
  if (!parsed.success) return output;
  const lean = projectLogEventsForModel(output);
  const leanEvents = (lean as { events?: LeanLogEvent[] }).events;
  if (!Array.isArray(leanEvents)) return output;
  return {
    streams: parsed.data.streams,
    ...(parsed.data.deniedStreamIds.length > 0
      ? { deniedStreamIds: parsed.data.deniedStreamIds }
      : {}),
    ...(parsed.data.truncated ? { truncated: true } : {}),
    events: leanEvents.map((event, index) => ({
      streamId: parsed.data.events[index]?.streamId,
      ...event,
    })),
    returned: leanEvents.length,
  };
}
