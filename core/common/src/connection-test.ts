import { z } from "zod";
import { egressErrorText, hasSystemErrorCode } from "./egress-error";
import { extractErrorMessage } from "./error-utils";
import { resolveText, type Text } from "./text";

/**
 * The ONE result of a "test connection" check, for every contributor that can
 * be tested before it is saved or used: an integration provider, an auth
 * strategy, a secrets backend, a telemetry source, a storage adapter.
 *
 * `ok: false` means the check COMPLETED and the target is not usable (cannot be
 * reached, credentials rejected, metadata unreadable). A check that cannot run
 * at all (a bad request, an unknown id) is an RPC error, not a result.
 */
export interface ConnectionTestOutcome {
  ok: boolean;
  /** One plain sentence for the person testing. Never contains a secret value. */
  message: Text;
  /** Technical detail shown collapsed: the underlying error, the checked values. */
  details?: string;
  /** Measured by the platform when the contributor does not set it. */
  durationMs?: number;
}

/** Longest `message` a result carries on the wire. */
export const MAX_CONNECTION_TEST_MESSAGE_CHARS = 2000;
/** Longest `details` a result carries on the wire. */
export const MAX_CONNECTION_TEST_DETAILS_CHARS = 8000;

/** The wire form of a {@link ConnectionTestOutcome}: `message` is resolved to a string. */
export const connectionTestResultSchema = z.object({
  ok: z.boolean().describe("Whether the connection check passed."),
  message: z
    .string()
    .max(MAX_CONNECTION_TEST_MESSAGE_CHARS)
    .describe("One plain sentence about the outcome. Never a secret value."),
  details: z
    .string()
    .max(MAX_CONNECTION_TEST_DETAILS_CHARS)
    .optional()
    .describe("Technical detail for a failure (the underlying error)."),
  durationMs: z
    .number()
    .nonnegative()
    .optional()
    .describe("How long the check took, in milliseconds."),
});

export type ConnectionTestResult = z.infer<typeof connectionTestResultSchema>;

/**
 * A failed test never answers with a system code: "getaddrinfo ENOTFOUND host"
 * becomes a sentence and moves to `details`. This is the one place every test
 * endpoint passes through, so no contributor has to think of it.
 */
function plainFailure({
  ok,
  message,
  details,
}: {
  ok: boolean;
  message: string;
  details?: string;
}): { message: string; details?: string } {
  if (ok || !hasSystemErrorCode({ text: message })) return { message, details };
  return {
    message: egressErrorText({ error: message }),
    details: (details ?? message).slice(0, MAX_CONNECTION_TEST_DETAILS_CHARS),
  };
}

/**
 * Resolve a contributor's outcome to the wire result: `message` becomes a plain
 * string, a system code in a failure becomes a sentence, and `durationMs` falls
 * back to the measured time.
 */
export function toConnectionTestResult({
  outcome,
  durationMs,
}: {
  outcome: ConnectionTestOutcome;
  durationMs?: number;
}): ConnectionTestResult {
  const measured = outcome.durationMs ?? durationMs;
  const { message, details } = plainFailure({
    ok: outcome.ok,
    message: resolveText(outcome.message),
    details: outcome.details,
  });
  return {
    ok: outcome.ok,
    message,
    ...(details === undefined ? {} : { details }),
    ...(measured === undefined ? {} : { durationMs: measured }),
  };
}

/**
 * Run a contributor's test and ALWAYS answer with a result: a thrown error is a
 * failed result (a test that cannot connect is a failure, not a server error),
 * and the elapsed time is measured here so every contributor reports it.
 */
export async function runConnectionTest({
  test,
  now = () => performance.now(),
}: {
  test: () => Promise<ConnectionTestOutcome> | ConnectionTestOutcome;
  now?: () => number;
}): Promise<ConnectionTestResult> {
  const started = now();
  try {
    const outcome = await test();
    return toConnectionTestResult({
      outcome,
      durationMs: Math.max(0, Math.round(now() - started)),
    });
  } catch (error) {
    return toConnectionTestResult({
      outcome: {
        ok: false,
        message: extractErrorMessage(error, "The test could not be run."),
      },
      durationMs: Math.max(0, Math.round(now() - started)),
    });
  }
}
