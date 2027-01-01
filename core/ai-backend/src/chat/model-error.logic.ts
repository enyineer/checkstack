import { APICallError } from "ai";
import { extractErrorMessage } from "@checkstack/common";
import { z } from "zod";

/**
 * Turn an error thrown by the model provider (or the agent loop) into a
 * USER-FACING message plus a STRUCTURED log detail. Pure + total: never throws.
 *
 * The AI SDK masks streaming errors by default (the UI gets a generic "An error
 * occurred"), which hid the provider's real HTTP response. We surface it
 * instead: an `APICallError` carries the provider's `statusCode` and
 * `responseBody`, which is exactly what an operator needs to forward to their
 * model provider when a turn fails (for example a 400 `invalid_prompt`).
 *
 * SECURITY: `responseBody` is the provider's ERROR payload, not our request, so
 * it never contains the integration credential. The request body (which carries
 * the api key in headers, never the body) is deliberately NOT echoed.
 */
export interface FormattedModelError {
  /** Shown in the chat UI in place of the SDK's masked generic error. */
  userMessage: string;
  /** Structured fields for the server log (never rendered verbatim to a user). */
  logDetail: Record<string, unknown>;
}

/** Cap the provider body we echo so a huge payload can't flood the UI or log. */
const MAX_LENGTH = 2000;

function truncate({ value }: { value: string }): string {
  return value.length > MAX_LENGTH
    ? `${value.slice(0, MAX_LENGTH)}... (truncated)`
    : value;
}

const errorDetailSchema = z.object({
  message: z.string().min(1),
  code: z.union([z.string(), z.number()]).nullish(),
});

/** The common error bodies of model servers: `{ error: { message, code } }`. */
const errorBodySchema = z.union([
  z.object({ error: errorDetailSchema }).transform(({ error }) => error),
  z.object({ error: z.string().min(1) }).transform(({ error }) => ({
    message: error,
    code: undefined,
  })),
  errorDetailSchema,
]);

/** The sentence inside a JSON error body, else the body as it is. */
function readableBody({ body }: { body: string }): string {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return body;
  }
  const parsed = errorBodySchema.safeParse(json);
  if (!parsed.success) return body;
  const { message, code } = parsed.data;
  return code === undefined || code === null || message.includes(String(code))
    ? message
    : `${message} (${code})`;
}

export function formatModelError({
  error,
}: {
  error: unknown;
}): FormattedModelError {
  // The service answered fine and reading the answer failed (it was too large,
  // the connection dropped): the SDK's own sentence says nothing, its cause does.
  if (
    APICallError.isInstance(error) &&
    error.cause instanceof Error &&
    error.statusCode !== undefined &&
    error.statusCode < 400
  ) {
    return formatModelError({ error: error.cause });
  }
  if (APICallError.isInstance(error)) {
    const status = error.statusCode ?? "unknown";
    const body =
      typeof error.responseBody === "string" && error.responseBody.length > 0
        ? truncate({ value: readableBody({ body: error.responseBody }) })
        : error.message;
    return {
      userMessage: `The AI connection answered with an error (HTTP ${status}): ${body}`,
      logDetail: {
        kind: "APICallError",
        statusCode: error.statusCode,
        url: error.url,
        isRetryable: error.isRetryable,
        responseBody: error.responseBody,
        message: error.message,
      },
    };
  }

  // Any other error (agent-loop bug, network, unknown): surface its message via
  // the shared extractor (handles Error, string, and unknown shapes uniformly).
  const message = extractErrorMessage(error);
  return {
    userMessage: `The assistant hit an error: ${truncate({ value: message })}`,
    logDetail: { kind: "error", message },
  };
}
