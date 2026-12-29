import { z } from "zod";
import {
  TelemetrySpanKindSchema,
  TelemetrySpanStatusCodeSchema,
} from "@checkstack/telemetry-common";
import { TraceSummarySchema } from "./schemas";

/**
 * Model-facing AI result projections for tracestream (see
 * the contract `ai.projectResult`). The chat/MCP read-loop re-enters the
 * real procedure AS the principal and gets the FULL output (authz + audit
 * unchanged); these mappers only trim the shape that enters the model's context
 * window.
 *
 * Slimming rationale:
 * - `searchTraces` rows are already lean summaries; we drop the two fields the
 *   model never reasons over (`retained`, `lastSpanAt`) AND the opaque
 *   `nextCursor` (a serialized keyset handle the model cannot use - it only
 *   wastes context every page).
 * - `getTrace` returns the FULL waterfall - every span with its attributes,
 *   events, links, resourceAttributes and timestamps. Those are UNBOUNDED
 *   records; a full trace blows the context. We keep the summary verbatim and
 *   reduce each span to the identity + shape fields the model needs to reason
 *   about the call tree.
 */

// ===========================================================================
// searchTraces (light): drop retained / lastSpanAt from each summary row
// ===========================================================================

const SearchTracesResultShape = z.object({
  traces: z.array(TraceSummarySchema),
});

/** A search summary trimmed to what the model reasons over. */
interface LeanTraceSummary {
  traceId: string;
  rootServiceName: string | null;
  rootSpanName: string | null;
  startTs: string;
  durationMs: number;
  spanCount: number;
  errorSpanCount: number;
  hasError: boolean;
}

export function projectSearchTracesForModel(output: unknown): unknown {
  const parsed = SearchTracesResultShape.safeParse(output);
  if (!parsed.success) return output;
  const { traces } = parsed.data;
  const lean: LeanTraceSummary[] = traces.map((t) => ({
    traceId: t.traceId,
    rootServiceName: t.rootServiceName,
    rootSpanName: t.rootSpanName,
    startTs: t.startTs.toISOString(),
    durationMs: t.durationMs,
    spanCount: t.spanCount,
    errorSpanCount: t.errorSpanCount,
    hasError: t.hasError,
  }));
  return { traces: lean, returned: lean.length };
}

// ===========================================================================
// getTrace (mandatory slim): summary verbatim, spans reduced to identity+shape
// ===========================================================================

/** The span fields we keep; everything else (attrs/events/links/ts) is dropped. */
const LeanSpanShape = z.object({
  spanId: z.string(),
  parentSpanId: z.string().nullable(),
  name: z.string(),
  serviceName: z.string().nullable(),
  kind: TelemetrySpanKindSchema,
  durationMs: z.number(),
  statusCode: TelemetrySpanStatusCodeSchema,
});

const GetTraceResultShape = z.object({
  summary: TraceSummarySchema,
  spans: z.array(LeanSpanShape.passthrough()),
  spanLimit: z.number().optional(),
});

interface LeanSpan {
  spanId: string;
  parentSpanId: string | null;
  name: string;
  serviceName: string | null;
  kind: z.infer<typeof TelemetrySpanKindSchema>;
  durationMs: number;
  statusCode: z.infer<typeof TelemetrySpanStatusCodeSchema>;
}

export function projectGetTraceForModel(output: unknown): unknown {
  const parsed = GetTraceResultShape.safeParse(output);
  // Defensive: on any shape mismatch return unchanged - the generic clamp is the
  // backstop, so a mismatch never crashes the read (it just sends the full shape).
  if (!parsed.success) return output;
  const { summary, spans, spanLimit } = parsed.data;
  const leanSpans: LeanSpan[] = spans.map((s) => ({
    spanId: s.spanId,
    parentSpanId: s.parentSpanId,
    name: s.name,
    serviceName: s.serviceName,
    kind: s.kind,
    durationMs: s.durationMs,
    statusCode: s.statusCode,
  }));
  return {
    summary,
    spans: leanSpans,
    spanCount: leanSpans.length,
    ...(spanLimit === undefined ? {} : { spanLimit }),
  };
}

// ===========================================================================
// findTraceById: lean per-stream summaries
// ===========================================================================

const FindTraceByIdShape = z.object({
  matches: z.array(z.object({ id: z.string(), streamName: z.string(), summary: TraceSummarySchema })),
});

/** Project a cross-stream trace lookup into stream + lean summary pairs. */
export function projectFindTraceByIdForModel(output: unknown): unknown {
  const parsed = FindTraceByIdShape.safeParse(output);
  if (!parsed.success) return output;
  return {
    matches: parsed.data.matches.map(({ id, streamName, summary: t }) => ({
      streamId: id,
      streamName,
      traceId: t.traceId,
      rootServiceName: t.rootServiceName,
      rootSpanName: t.rootSpanName,
      startTs: t.startTs.toISOString(),
      durationMs: t.durationMs,
      spanCount: t.spanCount,
      errorSpanCount: t.errorSpanCount,
      hasError: t.hasError,
    })),
  };
}
