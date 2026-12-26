import {
  userFacingError,
  formatDuration,
  type ConnectionTestResult,
} from "@checkstack/common";

/** The outcome of one connection test, as `ConnectionTestPanel` shows it (the platform-wide shape). */
export { connectionTestResultSchema, type ConnectionTestResult } from "@checkstack/common";

/** What the panel shows. */
export type ConnectionTestState =
  | { phase: "idle" }
  | { phase: "running"; token: number }
  | { phase: "done"; result: ConnectionTestResult };

/**
 * How long a test took, when that says something: `1250` -> `1.2 s`. Below one
 * second it is noise ("0 seconds" for a test that only read a setting).
 */
export function testDurationNote({ durationMs }: { durationMs: number | undefined }): string | undefined {
  if (durationMs === undefined || durationMs < 1000) return undefined;
  return formatDuration({ ms: durationMs, fractional: true });
}

/** A rejected `onTest` as a failed result (a test that cannot run is a failure). */
export function rejectionToResult({ error }: { error: unknown }): ConnectionTestResult {
  const { message, details } = userFacingError({
    error,
    fallback: "The test could not be run.",
  });
  return { ok: false, message, ...(details === undefined ? {} : { details }) };
}
