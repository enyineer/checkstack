import {
  parseRetryAfter,
  boundedFetch,
} from "@checkstack/backend-api";
import { failureOfStatus } from "./delivery-failure";
import { egressErrorText, type Logger } from "@checkstack/common";
import type { NotificationFailureKind } from "./strategy";

/**
 * Outcome of a [[postJson]] call. Discriminated on `ok`:
 * - `ok: true` carries the raw `Response` so callers can read service-specific
 *   success payloads (e.g. Pushover's `receipt`).
 * - `ok: false` carries a human-readable error string already suitable for
 *   surfacing back to operators via `NotificationDeliveryResult.error`.
 */
export type PostJsonResult =
  | { ok: true; response: Response }
  | {
      ok: false;
      error: string;
      /** Whether another try can help; forward it as `NotificationDeliveryResult.failure`. */
      failure: NotificationFailureKind;
      /**
       * Set on HTTP 429 only: how long to wait before retrying, read from the
       * vendor's hint (`Retry-After`, Discord `retry_after`, ...) with a 60s
       * default. Forward it as `NotificationDeliveryResult.retryAfterMs`.
       */
      retryAfterMs?: number;
    };

export interface PostJsonOptions {
  /** Absolute URL to POST to. */
  url: string;
  /** Body, JSON-stringified for you. */
  body: unknown;
  /**
   * Headers merged on top of `Content-Type: application/json`. Provide auth
   * tokens here (e.g. `Bearer ...`).
   */
  headers?: Record<string, string>;
  /** Request timeout. Defaults to 10s, matching the platform-wide default. */
  timeoutMs?: number;
  /**
   * How `fetch` treats an HTTP redirect. Defaults to `"follow"` (the fetch
   * default) for trusted, admin-configured service endpoints. For a
   * USER-SUPPLIED destination (e.g. the generic webhook channel), pass
   * `"error"` so any 3xx fails closed - otherwise an attacker-controlled
   * receiver can `302 Location:` the request at an internal/metadata host that
   * the pre-flight SSRF guard never got to validate.
   */
  redirect?: "follow" | "error" | "manual";
  /**
   * The `fetch` used to issue the request. Defaults to `boundedFetch`
   * (trusted, fixed vendor endpoints). For a USER-SUPPLIED destination pass
   * `createWebhookFetch({ logger })`, which pins the connection to the
   * validated IP and refuses every redirect (`redirect` is then irrelevant).
   */
  fetchImpl?: typeof fetch;
  /**
   * Short, human-readable service label used to build log messages and the
   * returned error string. Example: `"Discord"`, `"Slack webhook"`.
   */
  serviceName: string;
  logger: Logger;
}

/** Most of an error answer that is read: enough for a reason and a retry hint. */
const ERROR_BODY_MAX_BYTES = 8 * 1024;

/**
 * The start of an error answer, for a log line or a retry hint. Reads at most
 * `maxBytes` and drops the rest of the connection: the receiver may be anyone's
 * server, and an endless answer must not fill this pod's memory. Never throws.
 */
export async function readErrorText({
  response,
  maxBytes = ERROR_BODY_MAX_BYTES,
}: {
  response: Response;
  maxBytes?: number;
}): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  let read = 0;
  try {
    while (read < maxBytes) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      const part = value.subarray(0, maxBytes - read);
      read += part.byteLength;
      text += decoder.decode(part, { stream: true });
    }
    await reader.cancel();
  } catch {
    // What arrived so far still says something.
  }
  return text;
}

/**
 * Shared POST helper for notification strategies. Centralizes the
 * timeout-bounded fetch, non-2xx logging, and error mapping that every
 * webhook-style notification plugin (Discord, Slack, Teams, Webex, Telegram,
 * Gotify, Pushover, ...) was previously re-implementing inline.
 *
 * Plugins remain responsible for building the request body and interpreting
 * a successful `Response` (some services return JSON receipts; most return
 * 204 No Content).
 */
export async function postJson(
  options: PostJsonOptions,
): Promise<PostJsonResult> {
  const {
    url,
    body,
    headers = {},
    timeoutMs = 10_000,
    redirect = "follow",
    serviceName,
    logger,
    fetchImpl = boundedFetch,
  } = options;

  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      redirect,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      const errorText = await readErrorText({ response });
      logger.error(`Failed to send ${serviceName} message`, {
        status: response.status,
        error: errorText.slice(0, 500),
      });
      return {
        ok: false,
        error: `Failed to send ${serviceName} message: ${response.status}`,
        failure: failureOfStatus({ status: response.status }),
        ...(response.status === 429
          ? {
              retryAfterMs: parseRetryAfter({
                headers: response.headers,
                body: errorText,
                nowMs: Date.now(),
              }),
            }
          : {}),
      };
    }

    return { ok: true, response };
  } catch (error) {
    const message = egressErrorText({ error });
    logger.error(`${serviceName} request error`, { error: message });
    return {
      ok: false,
      failure: "retryable",
      error: `Failed to send ${serviceName} notification: ${message}`,
    };
  }
}
