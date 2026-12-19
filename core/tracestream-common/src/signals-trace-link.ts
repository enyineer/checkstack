import { buildSignalsHref } from "@checkstack/telemetry-common";

/** Padding around a trace's span window so its first/last spans stay in range. */
const WINDOW_PAD_MS = 60_000;

/**
 * Link that opens one trace in Explore > Signals (Traces tab), pinned to its
 * stream and to a window around the trace (absolute `from`/`to`, so an old
 * trace still opens instead of falling outside the default range). This is the
 * cross-link every investigation surface uses ("View trace" on a log line or a
 * run, a metric exemplar). The per-stream page link ({@link buildViewTraceHref})
 * stays for the stream's own settings page.
 */
export function buildSignalsTraceHref({
  streamId,
  traceId,
  startTs,
  endTs,
}: {
  streamId: string;
  traceId: string;
  startTs: Date;
  endTs: Date;
}): string {
  const keep = new URLSearchParams({
    from: new Date(startTs.getTime() - WINDOW_PAD_MS).toISOString(),
    to: new Date(endTs.getTime() + WINDOW_PAD_MS).toISOString(),
  });
  return buildSignalsHref({
    kind: "traces",
    filters: { stream: [streamId], trace: traceId },
    keep,
  });
}
