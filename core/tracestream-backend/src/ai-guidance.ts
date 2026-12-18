import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * How to work with trace streams: set one up (stream, ingestion source, system
 * links), investigate it (overview -> aggregates -> traces -> one waterfall)
 * and alert on it. Contributed through `aiGuidanceExtensionPoint`, so it
 * reaches the chat / headless prompt and the MCP instructions only for
 * principals who can use the trace tools.
 */
export const TRACE_STREAMS_INSTRUCTION =
  "A trace stream is a named container that spans are ingested into. " +
  "Set one up in three steps: create it with {{tool:tracestream.createStream}} " +
  "(optionally for one catalog environment from {{tool:catalog.listEnvironments}}), " +
  "feed it with a telemetry source ({{tool:telemetry.listSourceTypes}} with " +
  "signal traces, then {{tool:telemetry.createSource}} with a traces binding to " +
  "the stream id), and link it to the catalog systems it belongs to with " +
  "{{tool:tracestream.setSystemLinks}}. setSystemLinks replaces the whole set, " +
  "so read the current links with {{tool:tracestream.listSystemLinks}} first and " +
  "send them back with your additions; find systems with " +
  "{{tool:catalog.listSystems}} (you can only link systems you can read). " +
  "To investigate, resolve the stream id with {{tool:tracestream.listStreams}} " +
  "or, for a system, {{tool:tracestream.listStreamsForSystem}}. Start broad: " +
  "{{tool:tracestream.getStreamOverview}} for the 24-hour totals and " +
  "{{tool:tracestream.listImportantEvents}} for what recently went wrong. For " +
  "how slow, how often or the error rate over a window use the aggregates of " +
  "{{tool:tracestream.serviceStats}}, after discovering names with " +
  "{{tool:tracestream.listServices}} and {{tool:tracestream.listOperations}}. " +
  "Only then pull individual traces with {{tool:tracestream.searchTraces}} " +
  "(filters: serviceName, spanName, error or ok, duration bounds) and open one " +
  "waterfall with {{tool:tracestream.getTraceSummary}} to find the slow or " +
  "failing span. Across several streams or a whole system use " +
  "{{tool:tracestream.countTracesAcrossStreams}} first (cheap), then " +
  "{{tool:tracestream.searchTracesAcrossStreams}}. When you have a trace id from " +
  "a log line or an alert, look it up with {{tool:tracestream.findTraceById}} " +
  "and fetch the related log events with {{tool:logstream.findEventsByTraceId}}. " +
  "Every query needs an explicit time window; never invent stream ids, service " +
  "names or span names. To alert on traces, draft a health check with strategyId " +
  "\"tracestream.tracestream\" (config { streamId }) and the trace window or " +
  "operation latency collector; read their fields with " +
  "{{tool:healthcheck.getCapabilitySchema}} and create it with " +
  "{{tool:healthcheck.propose}}.";

/** The tools whose availability makes the trace playbook relevant. */
export const TRACE_STREAMS_TOOLS = [
  "tracestream.listStreams",
  "tracestream.createStream",
];

/** Guidance sections the trace-stream plugin contributes. */
export function buildTracestreamGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "traces",
      title: "Working with traces",
      body: TRACE_STREAMS_INSTRUCTION,
      tools: TRACE_STREAMS_TOOLS,
    },
  ];
}
