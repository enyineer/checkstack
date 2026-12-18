import { extractErrorMessage } from "@checkstack/common";
import type { TestSourceConfigResult } from "@checkstack/telemetry-common";

/**
 * Run a source dry run and ALWAYS answer with a result: a thrown error is a
 * failed (supported) result, and the elapsed time is measured here so every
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
    return { ...result, durationMs: result.durationMs ?? elapsed() };
  } catch (error) {
    return {
      supported: true,
      ok: false,
      message: extractErrorMessage(error, "The test could not be run."),
      durationMs: elapsed(),
    };
  }
}
