import { extractErrorMessage, toConnectionTestResult } from "@checkstack/common";
import { ORPCError } from "@orpc/server";
import type { TestSourceConfigResult } from "@checkstack/telemetry-common";

/**
 * Run a source dry run and ALWAYS answer with a result: a thrown error is a
 * failed (supported) result (except a refusal, an `ORPCError`), and the elapsed time is measured here so every
 * source type reports `durationMs` like every other connection test.
 */
export async function runSourceConfigTest({
  run,
  now = () => performance.now(),
}: {
  run: () => Promise<TestSourceConfigResult>;
  now?: () => number;
}): Promise<TestSourceConfigResult> {
  const started = now();
  const elapsed = () => Math.max(0, Math.round(now() - started));
  try {
    const result = await run();
    return { ...result, ...toConnectionTestResult({ outcome: result, durationMs: elapsed() }) };
  } catch (error) {
    // A test the caller may not run is refused, not a source that failed.
    if (error instanceof ORPCError) throw error;
    return {
      supported: true,
      ...toConnectionTestResult({
        outcome: {
          ok: false,
          message: extractErrorMessage(error, "The test could not be run."),
        },
        durationMs: elapsed(),
      }),
    };
  }
}
