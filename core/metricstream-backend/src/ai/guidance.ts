import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * How to build a metric-stream health check well: the discover -> draft ->
 * propose chain for the `metricstream.metric-window` collector, with the ratio
 * mode and the "no data reads as 0" trap spelled out. Contributed through
 * `aiGuidanceExtensionPoint`, so it reaches the system prompt / MCP
 * instructions only for a principal who can propose a health check.
 *
 * Tools are referenced through `{{tool:...}}` placeholders that resolve to the
 * provider-safe names the model sees.
 */
export const METRIC_CHECK_INSTRUCTION =
  "To alert on a metric stream, draft a health check with strategyId " +
  '"metricstream.metricstream" (config { streamId }) and the ' +
  '"metricstream.metric-window" collector. Discover real names first: ' +
  "{{tool:metricstream.listStreamsForPicker}} for the stream, " +
  "{{tool:metricstream.listMetricNames}} for metric names and their type, " +
  "{{tool:metricstream.listLabelKeys}} and " +
  "{{tool:metricstream.listLabelValues}} for exact-match labelFilters. " +
  "Read the collector's fields with {{tool:healthcheck.getCapabilitySchema}}. " +
  "For an error rate, saturation or a mean latency, use a RATIO instead of an " +
  "absolute threshold: set denominatorMetricName (it may equal metricName, with " +
  "different labelFilters / denominatorLabelFilters), numeratorField and " +
  "denominatorField, then assert on `ratio` (0.05 = 5%). Use increase or " +
  "ratePerSecond for counters and lastValue/avgValue/maxValue/minValue for " +
  "gauges; increase on a gauge is always 0 and is rejected. Examples: 5xx / " +
  "all requests = requests_total{code=500} increase / requests_total " +
  "increase; mean latency = <histogram>_sum increase / <histogram>_count " +
  "increase; connection saturation = backends lastValue / max connections " +
  "lastValue. Set minDenominator (e.g. 20 requests) so a quiet period does not " +
  "page: a skipped ratio reports ratio 0 and ratioEvaluated false, so " +
  "`ratio lessThan X` passes while traffic is too low. For a `greaterThan` " +
  "ratio assertion (free / total above 10%), add `ratioEvaluated isTrue` so " +
  "missing data fails instead of reading as 0. For a per-label rate (any " +
  "tRPC procedure or route above 5% errors) set groupBy to that label key " +
  "(find it with {{tool:metricstream.listLabelKeys}}): the ratio is then " +
  "also computed per label value, minDenominator applies per group, and " +
  "`worstGroupRatio` / `worstGroup` report the worst one, so assert " +
  "`worstGroupRatio lessThan 0.05` in ONE check instead of one check per " +
  "value. `ratio` stays the overall rate. A selection with no data " +
  "reports 0 for every value field, which passes every lessThan assertion: " +
  "also assert `secondsSinceLastSample lessThan <a few intervals>` so a " +
  "metric that stopped arriving is caught. Validate with " +
  "{{tool:healthcheck.validateConfiguration}} and create with " +
  "{{tool:healthcheck.propose}}.";

/** The tools whose availability makes the metric-check playbook relevant. */
export const METRIC_CHECK_TOOLS = [
  "healthcheck.propose",
  "metricstream.listMetricNames",
];

/** Guidance sections the metric-stream plugin contributes. */
export function buildMetricstreamGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "metric-checks",
      label: "Alerting on metric streams",
      body: METRIC_CHECK_INSTRUCTION,
      tools: METRIC_CHECK_TOOLS,
    },
  ];
}
