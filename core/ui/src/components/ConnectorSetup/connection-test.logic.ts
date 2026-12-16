import { extractErrorMessage, formatDuration } from "@checkstack/common";
import { z } from "zod";

/** The outcome of one connection test, as `ConnectionTestPanel` shows it. */
export const connectionTestResultSchema = z.object({
  ok: z.boolean(),
  message: z.string(),
  /** Technical detail for a failure (shown in a collapsible mono block). */
  details: z.string().optional(),
  durationMs: z.number().nonnegative().optional(),
});

export type ConnectionTestResult = z.infer<typeof connectionTestResultSchema>;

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
  return { ok: false, message: extractErrorMessage(error, "The test could not be run.") };
}
