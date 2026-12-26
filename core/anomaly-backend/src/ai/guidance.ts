import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * How to look into and tune anomaly detection well. Contributed through
 * `aiGuidanceExtensionPoint`, so it reaches the system prompt and the MCP
 * instructions only for a principal who can read the anomaly feed.
 */
export const ANOMALY_TUNING_INSTRUCTION =
  "To see what anomaly detection found, start with " +
  "{{tool:anomaly.getAnomalyCounts}} for how many anomalies are open, then " +
  "page through them with {{tool:anomaly.listAnomaliesPage}} (filter by " +
  "systemIds, states and a from/to window; pass nextCursor for more). To tune " +
  "detection, find the health check with {{tool:anomaly.listAnomalyRules}} " +
  "(settings summary, per-system exceptions and open anomalies per check), " +
  "read its settings with {{tool:anomaly.getAnomalyConfig}} and send the " +
  "complete changed object back with {{tool:anomaly.updateAnomalyConfig}}; a " +
  "per-system exception goes through {{tool:anomaly.getAnomalyAssignmentConfig}} " +
  "and {{tool:anomaly.updateAnomalyAssignmentConfig}}. A field's " +
  "`sensitivity` is a level: very-high, high, normal, reduced, low, very-low " +
  "or minimal (most to fewest alerts); to quiet a noisy field pick a lower " +
  "level or raise its confirmationWindow. Common mistakes: " +
  "suppressing ({{tool:anomaly.suppressAnomaly}}) hides one confirmed anomaly " +
  "for everyone until the metric changes again, while muting " +
  "({{tool:anomaly.muteAnomalyNotification}}) only stops the caller's own " +
  "notifications and changes nothing for others; neither changes detection. " +
  "To stop false alarms for good, change the settings instead. Pass system " +
  "and configuration ids, never names.";

/** The tools whose availability makes the anomaly playbook relevant. */
export const ANOMALY_TUNING_TOOLS = [
  "anomaly.listAnomaliesPage",
  "anomaly.listAnomalyRules",
];

/** Guidance sections the anomaly plugin contributes. */
export function buildAnomalyGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "tuning",
      label: "Investigating and tuning anomaly detection",
      body: ANOMALY_TUNING_INSTRUCTION,
      tools: ANOMALY_TUNING_TOOLS,
    },
  ];
}
