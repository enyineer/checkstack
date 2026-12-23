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

/** `850` -> `850 ms`, `1250` -> `1.2 s` (the shared measured-duration format). */
export function formatTestDuration({ durationMs }: { durationMs: number }): string {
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
