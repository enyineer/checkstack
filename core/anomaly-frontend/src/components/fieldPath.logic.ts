/**
 * Field path humanization for anomaly rows (pure, shared by the system widget
 * and the Anomalies page).
 */

/**
 * Parses a raw anomaly field path like
 *   `collectors.healthcheck-http.request.responseTimeMs`
 * into structured display info:
 *   { label: "Response time", source: "HTTP request", strategy: "healthcheck-http" }
 */
export function parseFieldPath(fieldPath: string): {
  label: string;
  source: string;
  strategy: string;
} {
  // Field paths follow the pattern: collectors.<strategyId>.<collectorId>.<fieldName>
  const parts = fieldPath.split(".");

  if (parts[0] !== "collectors" || parts.length < 3) {
    return { label: fieldPath, source: "", strategy: "" };
  }

  const strategyId = parts[1]; // e.g. "healthcheck-http"
  const fieldName = parts.at(-1) ?? fieldPath; // e.g. "responseTimeMs"

  // Extract collector id (everything between strategy and field)
  const collectorParts = parts.slice(2, -1); // e.g. ["request"]
  const collectorId = collectorParts.join(" "); // e.g. "request"

  return {
    label: humanizeFieldName(fieldName),
    source: humanizeCollectorSource(strategyId, collectorId),
    strategy: strategyId,
  };
}

/** Convert camelCase/snake_case field names to human-readable labels */
function humanizeFieldName(name: string): string {
  // Strip common suffixes for cleaner display
  const cleaned = name
    .replace(/Ms$/, "")
    .replace(/Seconds$/, "")
    .replace(/Bytes$/, "")
    .replace(/Count$/, "");

  // camelCase → spaces
  const spaced = cleaned.replaceAll(/([a-z])([A-Z])/g, "$1 $2");

  // snake_case → spaces
  const words = spaced.replaceAll("_", " ");

  // Sentence case: only the first letter is capitalised.
  const lower = words.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function humanizeCollectorSource(strategyId: string, collectorId: string): string {
  const cleanStrategy = strategyId.replace(/^healthcheck-/, "").toUpperCase();

  if (collectorId) {
    const spaced = collectorId.split("-").join(" ");
    const cleanCollector = spaced.charAt(0).toUpperCase() + spaced.slice(1);
    return `${cleanStrategy} · ${cleanCollector}`;
  }

  return cleanStrategy;
}
