import {
  createGuardedFetch,
  DEFAULT_EGRESS_DENY_CIDRS,
  resolveAndValidateHost,
  SsrfBlockedError,
  type GuardedLookupFn,
} from "@checkstack/backend-api";
import { type Logger } from "@checkstack/common";
import type { NotificationFailureKind } from "./strategy";

/**
 * SSRF denylist for USER-SUPPLIED outbound URLs (webhook channel, Discord/Slack
 * incoming webhooks, a Gotify server URL, a Backstage base URL, ...).
 *
 * Policy: block the classic exfiltration / pivot targets ONLY -
 * cloud-metadata, link-local, IPv6 ULA (all via `DEFAULT_EGRESS_DENY_CIDRS`),
 * the loopback interface (`127.0.0.0/8`, `::1/128`), and the "this host"
 * `0.0.0.0/8` alias (a loopback bypass). Internal RFC1918 / CGNAT ranges are
 * deliberately ALLOWED, because a self-hosted internal Gotify / Backstage /
 * webhook receiver on `10.x` / `192.168.x` is a legitimate, common target.
 */
export const WEBHOOK_EGRESS_DENY_CIDRS: readonly string[] = [
  ...DEFAULT_EGRESS_DENY_CIDRS, // cloud-metadata + link-local + IPv6 ULA
  "0.0.0.0/8", // "this host" (loopback bypass)
  "127.0.0.0/8", // IPv4 loopback
  "::1/128", // IPv6 loopback
];

/** Outcome of {@link validateWebhookUrl}. */
export type WebhookUrlValidation =
  | { ok: true }
  | {
      ok: false;
      error: string;
      /**
       * Forward it as `NotificationDeliveryResult.failure`: a name that does not
       * resolve right now (`retryable`) may resolve in a minute, an address that
       * is refused (`permanent`) stays refused.
       */
      failure: NotificationFailureKind;
    };

/**
 * The host of a user-supplied URL, for a log line. The rest of a webhook URL
 * (its path and query) is a credential and never belongs in a log.
 */
export function urlHostForLog({ url }: { url: string }): string {
  return URL.canParse(url) ? new URL(url).host : "(invalid URL)";
}

/**
 * Validate a user-supplied outbound URL before dispatch: it must be a
 * well-formed http(s) URL, and its host must not resolve to any denied egress
 * range. Reuses the platform SSRF guard (`resolveAndValidateHost`), which
 * resolves the host to IP(s) and rejects the request when ANY resolved address
 * is denied - so a public-looking name that resolves to a private IP is caught
 * too.
 *
 * This is a PRE-FLIGHT check only (it produces the operator-facing "blocked"
 * message). Every caller MUST ALSO send the request through
 * {@link createWebhookFetch} (e.g. `postJson({ ..., fetchImpl })`), which
 * re-validates the host, pins the connection to the validated IP (closing the
 * DNS-rebind window between this check and the connect), and refuses every
 * redirect.
 */
export async function validateWebhookUrl({
  url,
  lookupFn,
}: {
  url: string;
  lookupFn?: (
    hostname: string,
  ) => Promise<Array<{ address: string; family: number }>>;
}): Promise<WebhookUrlValidation> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return {
      ok: false,
      failure: "permanent",
      error: "This is not a valid URL.",
    };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      failure: "permanent",
      error: `URL must be http or https (got "${parsed.protocol}").`,
    };
  }

  try {
    await resolveAndValidateHost({
      host: parsed.hostname,
      denyCidrs: WEBHOOK_EGRESS_DENY_CIDRS,
      ...(lookupFn ? { lookupFn } : {}),
    });
    return { ok: true };
  } catch (error) {
    if (error instanceof SsrfBlockedError) {
      return {
        ok: false,
        failure: "permanent",
        error:
          "Addresses inside your own network are blocked for safety. " +
          "Use an address that is reachable from the internet.",
      };
    }
    return {
      ok: false,
      failure: "retryable",
      error: `Could not resolve host "${parsed.hostname}".`,
    };
  }
}

/**
 * Test / wiring seam for user-supplied notification egress. Production code
 * passes nothing; tests inject a DNS stub and / or a `fetch` stub so they never
 * touch real DNS or the network.
 */
export interface WebhookEgressOptions {
  /** DNS resolver used to resolve and validate the target host. */
  lookupFn?: GuardedLookupFn;
  /**
   * Issue the request with this `fetch` instead of the pinned transport. The
   * host is still validated, but the DNS-rebind window is NOT closed - tests
   * only.
   */
  fetchImpl?: typeof fetch;
}

/**
 * Thrown by {@link createWebhookFetch} when the receiver answers with a 3xx.
 *
 * @public Thrown by the webhook helpers; a strategy catches it to explain the wrong
 * address.
 */
export class WebhookRedirectError extends Error {
  constructor(status: number) {
    super(
      `unexpected redirect (HTTP ${status}); redirects are refused for ` +
        "user-supplied notification URLs",
    );
    this.name = "WebhookRedirectError";
  }
}

/** Largest response body read from a user-supplied URL. */
const MAX_WEBHOOK_RESPONSE_BYTES = 1024 * 1024;

/**
 * The response with its body cut off at `maxBytes`: reading more fails. The
 * receiver is somebody's own server, and what it answers must never decide how
 * much memory this pod uses.
 */
function withBoundedBody({
  response,
  maxBytes,
}: {
  response: Response;
  maxBytes: number;
}): Response {
  // A 204/205/304 cannot be rebuilt with a body.
  if (!response.body || [204, 205, 304].includes(response.status)) return response;
  const reader = response.body.getReader();
  let read = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) return controller.close();
      read += value.byteLength;
      if (read > maxBytes) {
        await reader.cancel();
        controller.error(new Error("The answer is too large"));
        return;
      }
      controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

/**
 * Build the `fetch` used to deliver to a USER-SUPPLIED notification URL
 * (webhook channel, Discord / Slack incoming webhooks, a Gotify server, a
 * Backstage base URL). Pass it as `postJson({ ..., fetchImpl })`, or call it
 * directly.
 *
 * Built on the platform `createGuardedFetch`:
 * - The host is resolved and validated against {@link WEBHOOK_EGRESS_DENY_CIDRS}
 *   and the socket is pinned to exactly the validated address(es), so a
 *   short-TTL name cannot pass {@link validateWebhookUrl} with a public IP and
 *   then connect to loopback / cloud metadata (DNS rebinding).
 * - Redirects are never followed: ANY 3xx rejects with a
 *   {@link WebhookRedirectError}, matching the previous `redirect: "error"`
 *   behavior (the failure surfaces through `postJson`'s error mapping).
 * - A response body is readable up to `maxResponseBytes` (1 MiB).
 * - When an `HTTP(S)_PROXY` env var applies to the target, the guarded fetch
 *   uses native `fetch` through the proxy (pre-flight validated), so proxied
 *   deployments keep working.
 */
export function createWebhookFetch({
  logger,
  lookupFn,
  fetchImpl,
  denyCidrs = WEBHOOK_EGRESS_DENY_CIDRS,
  maxResponseBytes = MAX_WEBHOOK_RESPONSE_BYTES,
}: WebhookEgressOptions & {
  logger: Logger;
  /** Most of a response body that may be read (default 1 MiB). */
  maxResponseBytes?: number;
  /** Override the denylist. Tests only (e.g. to reach a loopback receiver). */
  denyCidrs?: readonly string[];
}): typeof fetch {
  const guarded = createGuardedFetch({
    logger,
    denyCidrs,
    maxRedirects: 0,
    ...(lookupFn === undefined ? {} : { lookupFn }),
    ...(fetchImpl === undefined ? {} : { fetchImpl }),
  });
  const webhookFetch = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const response = await guarded(input, init);
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new WebhookRedirectError(response.status);
    }
    return withBoundedBody({ response, maxBytes: maxResponseBytes });
  };
  // Callers only ever invoke it; see createGuardedFetch for the same cast.
  return webhookFetch as unknown as typeof fetch;
}
