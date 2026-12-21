import { extractErrorMessage } from "@checkstack/common";
import {
  createGuardedFetch,
  DEFAULT_EGRESS_DENY_CIDRS,
  resolveAndValidateHost,
  SsrfBlockedError,
  type GuardedLookupFn,
  type Logger,
} from "@checkstack/backend-api";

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
export type WebhookUrlValidation = { ok: true } | { ok: false; error: string };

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
    return { ok: false, error: `Invalid URL: "${url}".` };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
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
        error:
          "Refusing to deliver to a private/internal/reserved address. " +
          "The URL must point at a publicly reachable host.",
      };
    }
    return {
      ok: false,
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

/** Thrown by {@link createWebhookFetch} when the receiver answers with a 3xx. */
export class WebhookRedirectError extends Error {
  constructor(status: number) {
    super(
      `unexpected redirect (HTTP ${status}); redirects are refused for ` +
        "user-supplied notification URLs",
    );
    this.name = "WebhookRedirectError";
  }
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
 *   behaviour (the failure surfaces through `postJson`'s error mapping).
 * - When an `HTTP(S)_PROXY` env var applies to the target, the guarded fetch
 *   uses native `fetch` through the proxy (pre-flight validated), so proxied
 *   deployments keep working.
 */
export function createWebhookFetch({
  logger,
  lookupFn,
  fetchImpl,
  denyCidrs = WEBHOOK_EGRESS_DENY_CIDRS,
}: WebhookEgressOptions & {
  logger: Logger;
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
    return response;
  };
  // Callers only ever invoke it; see createGuardedFetch for the same cast.
  return webhookFetch as unknown as typeof fetch;
}

function errorCodeOf({ error }: { error: unknown }): string | undefined {
  for (let current = error, depth = 0; current && depth < 4; depth++) {
    if (typeof current !== "object") return undefined;
    const record = current as { code?: unknown; cause?: unknown };
    if (typeof record.code === "string") return record.code;
    current = record.cause;
  }
  return undefined;
}

/**
 * Turn a transport error (a mail server, a chat API) into the plain wording
 * every delivery channel shows, so a failed email reads like a failed webhook
 * ("Could not resolve host ...") instead of the raw `getaddrinfo ENOTFOUND`.
 * `host` is the server the channel tried to reach, when it knows it. Anything
 * unrecognized keeps its own message.
 */
export function describeDeliveryError({
  error,
  host,
}: {
  error: unknown;
  host?: string;
}): string {
  const raw = extractErrorMessage(error);
  const code = errorCodeOf({ error });
  const where = host ? ` "${host}"` : "";
  if (
    (code !== undefined && ["ENOTFOUND", "EAI_AGAIN", "EDNS", "ENODATA"].includes(code)) ||
    /getaddrinfo|ENOTFOUND|EAI_AGAIN/.test(raw)
  ) {
    const fromMessage = /(?:ENOTFOUND|EAI_AGAIN)\s+(\S+)/.exec(raw)?.[1];
    const name = host ?? fromMessage;
    return `Could not resolve host${name ? ` "${name}"` : ""}.`;
  }
  if (code === "ECONNREFUSED" || /ECONNREFUSED|connection refused/i.test(raw)) {
    return `Connection refused${host ? ` by "${host}"` : ""}.`;
  }
  if (
    code === "ETIMEDOUT" ||
    code === "ESOCKETTIMEDOUT" ||
    /ETIMEDOUT|timed out|timeout/i.test(raw)
  ) {
    return `Timed out waiting for${where || " the server"}.`;
  }
  if (code === "EAUTH" || /invalid login|authentication failed|auth(entication)? (failed|unsuccessful)/i.test(raw)) {
    return "The server rejected the username or password.";
  }
  if (
    (code !== undefined && /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|HOSTNAME_MISMATCH/i.test(code)) ||
    /certificate/i.test(raw)
  ) {
    return `Could not verify the security certificate of${where || " the server"}.`;
  }
  return raw;
}
