import type { AiGuidanceSection } from "@checkstack/ai-backend";
import {
  LOGSTREAM_STRATEGY_ID,
  pluginMetadata,
} from "@checkstack/logstream-common";
import { PATTERN_OCCURRENCE_COLLECTOR_ID } from "../health/pattern-occurrence-collector";

/** Fully-qualified ids, as {{tool:healthcheck.propose}} expects them. */
export const LOGSTREAM_QUALIFIED_STRATEGY_ID = `${pluginMetadata.pluginId}.${LOGSTREAM_STRATEGY_ID}`;
export const PATTERN_OCCURRENCE_QUALIFIED_COLLECTOR_ID = `${pluginMetadata.pluginId}.${PATTERN_OCCURRENCE_COLLECTOR_ID}`;

/**
 * How to alert on a log message, including one that has NEVER occurred yet.
 *
 * The `pattern-occurrence` collector takes a `patternId`, and mined patterns
 * only exist once a matching line arrived - so an agent looking only at
 * {{tool:logstream.listPatterns}} concludes the error it most wants to watch
 * cannot get a check. A user-authored pattern exists from the moment it is
 * created; this section spells out that chain (and the assertion polarity, since
 * an assertion is a HEALTH condition, not an alert condition).
 */
export const LOG_PATTERN_ALERT_INSTRUCTION =
  "To alert on a specific log message, watch its pattern with a " +
  `health check with strategyId "${LOGSTREAM_QUALIFIED_STRATEGY_ID}" (config ` +
  `{ streamId }) and the collector "${PATTERN_OCCURRENCE_QUALIFIED_COLLECTOR_ID}" ` +
  "(config { patternId }). " +
  "If the message already occurred, find its pattern id with " +
  "{{tool:logstream.listPatterns}}. If it has NOT occurred yet (a " +
  "circuit-breaker trip, an out-of-memory error, a failover), do not give " +
  "up: define the pattern up front. 1) Turn a sample line, real or " +
  "hypothetical, into a template with {{tool:logstream.maskLine}}; keep the " +
  "words that identify the message literal and leave the variable parts as " +
  "<*>. 2) Check it with {{tool:logstream.testPattern}}: 0 matches is " +
  "expected for a message that has not happened, while a large count means " +
  "the template is too broad. 3) Create it with " +
  "{{tool:logstream.createPattern}} and use the returned id as patternId. " +
  "4) Propose the check with {{tool:healthcheck.propose}}. An assertion is " +
  "a health condition (the run turns unhealthy when it fails), so to alert " +
  "when the message appears assert occurrenceCount equals 0; to alert when " +
  "an expected heartbeat goes quiet assert minutesSinceLastSeen lessThan " +
  "the allowed gap. Templates are matched on the masked first line of the " +
  "log body unless the stream mines the full body, and they must match the " +
  "whole line token by token, so build them from a realistic line rather " +
  "than a fragment.";

/** The tools whose availability makes the log-pattern alert playbook relevant. */
export const LOG_PATTERN_ALERT_TOOLS = [
  "logstream.createPattern",
  "healthcheck.propose",
];

/** Guidance sections the log-stream plugin contributes. */
export function buildLogstreamGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "log-pattern-alerts",
      title: "Alerting on log messages",
      body: LOG_PATTERN_ALERT_INSTRUCTION,
      tools: LOG_PATTERN_ALERT_TOOLS,
    },
  ];
}
