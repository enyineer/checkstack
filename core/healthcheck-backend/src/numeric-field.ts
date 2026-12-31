import { toNumberOrNull } from "@checkstack/automation-backend-api";

/**
 * Extract a numeric field from a `healthcheck.check.completed` payload.
 *
 * The hook payload's shape is:
 *
 *   { systemId, configurationId, status, latencyMs?, result?, timestamp }
 *
 * where `result` is the per-check collectors map
 * (`{ <collectorId>: { <field>: value, … }, … }`).
 *
 * Supported field paths:
 *   - `latencyMs`                → payload.latencyMs (top-level)
 *   - `collectors.<id>.<field>`  → payload.result.<id>.<field>
 *   - `<id>.<field>`             → payload.result.<id>.<field>
 *
 * (`p95LatencyMs` is a windowed aggregate, absent per-check — read it via
 * the `health.*` scope / a `numeric_state` condition instead.)
 *
 * Returns null when the path is absent or non-numeric.
 */
export function extractNumericField(
  payload: Record<string, unknown>,
  field: string,
): number | null {
  // Top-level latency is the common case.
  if (field === "latencyMs") {
    return toNumberOrNull(payload.latencyMs);
  }

  // Everything else is a collector field under `result` (the collectors
  // map). Accept an optional leading `collectors.` for readability.
  const collectors = isRecord(payload.result) ? payload.result : undefined;
  if (!collectors) return null;
  const path = field.startsWith("collectors.")
    ? field.slice("collectors.".length)
    : field;
  // A check item's id may itself contain dots, so match the ids there are.
  const id = Object.keys(collectors).find((key) => path.startsWith(`${key}.`));
  return id === undefined
    ? null
    : toNumberOrNull(
        resolvePath({ root: collectors[id], path: path.slice(id.length + 1) }),
      );
}

/**
 * Why `field` can never be read from a completed check, or `undefined` when it
 * can. Every collector field is `<collector>.<field>`, so a name without a dot
 * other than `latencyMs` (an average or percentile, a typo) would save and then
 * never fire.
 */
export function numericFieldProblem({
  field,
}: {
  field: string;
}): string | undefined {
  if (field === "latencyMs") return undefined;
  const path = field.startsWith("collectors.")
    ? field.slice("collectors.".length)
    : field;
  const segments = path.split(".");
  if (segments.length >= 2 && segments.every((segment) => segment.length > 0)) {
    return undefined;
  }
  return (
    `A completed check has no field "${field}". Use latencyMs, or a collector field such as collectors.http.responseTimeMs. ` +
    "Averages and percentiles are not part of one check: read them with a numeric_state condition, for example on health.system.p95_latency_ms."
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Resolve a dotted path against a nested record. Returns undefined on miss. */
function resolvePath({ root, path }: { root: unknown; path: string }): unknown {
  let current: unknown = root;
  for (const segment of path.split(".")) {
    if (!isRecord(current)) return undefined;
    current = current[segment];
  }
  return current;
}
