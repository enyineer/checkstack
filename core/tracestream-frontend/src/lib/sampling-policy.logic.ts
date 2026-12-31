import {
  TraceSamplingConfigSchema,
  type TraceSamplingConfig,
} from "@checkstack/tracestream-common";

/** The slow-trace threshold a re-enabled rule starts from (the schema default). */
export const DEFAULT_SLOW_TRACE_THRESHOLD_MS = 1000;

/**
 * The full sampling policy of a (possibly partial or missing) form value:
 * omitted fields take the schema defaults, and an invalid value (never
 * expected from the form) falls back to the defaults instead of crashing the
 * editor.
 */
export function resolveSamplingPolicy(value: unknown): TraceSamplingConfig {
  const parsed = TraceSamplingConfigSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : TraceSamplingConfigSchema.parse({});
}
