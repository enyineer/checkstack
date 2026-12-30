import { DEFAULT_MAX_RESPONSE_BYTES, withBoundedBody } from "./response-cap";
import type { Logger } from "@checkstack/common";
/**
 * SSRF-guarded `fetch` for outbound requests to attacker-influenced URLs (a
 * config-derived vendor API, a metrics endpoint, a user-supplied target).
 *
 * Every request is pre-flight validated with the SSRF guard: the host is
 * resolved and rejected if ANY resolved IP is in the denied egress ranges
 * (cloud-metadata / link-local by default), and only `http`/`https` schemes are
 * allowed (blocking `file:`/`data:` and other scheme escapes).
 *
 * Redirects are followed MANUALLY, re-validating each hop's host, so a 3xx to an
 * internal address cannot bypass the pre-flight check (bounded by
 * `maxRedirects`). Set `maxRedirects: 0` to NOT follow redirects at all - the
 * 3xx response is returned as-is so the caller can inspect it.
 *
 * DNS-REBIND PINNING: by default every hop is issued through the pinned
 * transport (`pinned-http-transport.ts`, on `node:http(s)`). The host is
 * resolved ONCE, EVERY returned address is validated (including the
 * IPv6-embedded-IPv4 canonicalization), and the socket's `lookup` hands back
 * only that validated set - the connection is made to exactly the checked IP,
 * so a short-TTL name cannot answer a public IP to the guard and
 * `169.254.169.254` / loopback to the socket. The URL keeps its hostname, so
 * the `Host` header, TLS SNI + certificate verification, and `Response.url`
 * are unchanged. The response is a real `Response` mirroring `fetch`
 * (headers incl. multiple set-cookie, streaming body, gzip/deflate/br/zstd
 * decoding, abort via `signal`).
 *
 * Two cases deliberately keep native `fetch` (pre-flight validated, with the
 * narrow DNS-rebind window that implies):
 *
 * - A process egress proxy (`HTTP_PROXY` / `HTTPS_PROXY`, not exempted by
 *   `NO_PROXY`) applies to the target. Bun's `fetch` honors those variables and
 *   `node:http` does not; the proxy resolves the name itself and is the egress
 *   boundary, so bypassing it would break proxied deployments.
 * - The caller injects `fetchImpl` (tests, and the HTTP health check, which
 *   stays on native `fetch` for HTTP/2 and its timing model).
 */

import { isBrandedInstance } from "@checkstack/common";
import {
  resolveAndValidateAddresses,
  DEFAULT_EGRESS_DENY_CIDRS,
  SsrfBlockedError,
} from "./ssrf-guard";
import {
  pinnedHttpRequest,
  type PinnedAddress,
  type PinnedTlsOptions,
} from "./pinned-http-transport";
import { z } from "zod";
import { proxyEnvAppliesTo, type ProxyEnv } from "./egress-proxy-env";
import { resolveOutboundCa } from "./outbound-tls-trust";

const tlsInitSchema = z.object({
  tls: z
    .object({
      ca: z.union([z.string(), z.array(z.string())]).optional(),
      cert: z.string().optional(),
      key: z.string().optional(),
      rejectUnauthorized: z.boolean().optional(),
    })
    .optional(),
});

/** The `tls` settings of a request init (Bun's `fetch` extension), if any. */
function tlsOfInit(init: RequestInit): PinnedTlsOptions | undefined {
  const parsed = tlsInitSchema.safeParse(init);
  return parsed.success ? parsed.data.tls : undefined;
}

/** Schemes a guarded fetch may request. */
const ALLOWED_SCHEMES = new Set(["http:", "https:"]);

/** DNS resolver seam mirroring `resolveAndValidateHost`'s lookup contract. */
export type GuardedLookupFn = (
  hostname: string,
) => Promise<Array<{ address: string; family: number }>>;

const GUARDED_FETCH_ERROR_BRAND = Symbol.for("checkstack.backend-api.GuardedFetchError");

/** Error thrown for a request the guard refuses to issue. */
export class GuardedFetchError extends Error {
  /** Recognized by `instanceof` across copies of this package. */
  readonly [GUARDED_FETCH_ERROR_BRAND] = true as const;

  static [Symbol.hasInstance](value: unknown): boolean {
    return isBrandedInstance({
      self: this,
      base: GuardedFetchError,
      brand: GUARDED_FETCH_ERROR_BRAND,
      value,
    });
  }

  constructor(message: string) {
    super(message);
    this.name = "GuardedFetchError";
  }
}

/**
 * Build an SSRF-guarded `fetch`. The returned function matches the global
 * `fetch` signature so it can be handed anywhere a `fetch` is expected.
 */
export function createGuardedFetch({
  logger,
  denyCidrs = DEFAULT_EGRESS_DENY_CIDRS,
  lookupFn,
  skipDenied = false,
  maxRedirects = 5,
  maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES,
  fetchImpl,
  proxyEnv,
}: {
  logger: Logger;
  denyCidrs?: readonly string[];
  lookupFn?: GuardedLookupFn;
  /** See `resolveAndValidateAddresses`. */
  skipDenied?: boolean;
  /**
   * Maximum redirects to follow, re-validating each hop. `0` means "do not
   * follow" - the first 3xx response is returned as-is.
   */
  maxRedirects?: number;
  /** Most of an answer that may be read (default 32 MiB). */
  maxResponseBytes?: number;
  /**
   * Issue each hop with this `fetch` instead of the pinned transport. The host
   * is still pre-flight validated per hop, but `fetchImpl` re-resolves DNS, so
   * the DNS-rebind window is NOT closed. For tests, and for callers that must
   * stay on native `fetch` (the HTTP health check).
   */
  fetchImpl?: typeof fetch;
  /**
   * Environment consulted for `HTTP(S)_PROXY` / `NO_PROXY` (defaults to
   * `process.env`, read per request). Injectable for tests.
   */
  proxyEnv?: ProxyEnv;
}): typeof fetch {
  /**
   * Issue ONE hop. Pinned to the validated `addresses` unless the caller
   * injected `fetchImpl` or an env egress proxy applies (see the module note).
   */
  const issueHop = async ({
    url,
    parsed,
    init,
    addresses,
  }: {
    url: string;
    parsed: URL;
    init: RequestInit;
    addresses: PinnedAddress[];
  }): Promise<Response> => {
    if (fetchImpl !== undefined) {
      return fetchImpl(url, { ...init, redirect: "manual" });
    }
    // The platform's extra trusted certificates (Settings > Outbound network),
    // resolved per request so a change applies on every pod without a restart.
    // A CA the caller states itself takes precedence.
    const callerTls = tlsOfInit(init);
    const platformCa =
      parsed.protocol === "https:" && callerTls?.ca === undefined
        ? await resolveOutboundCa()
        : undefined;
    const tls: PinnedTlsOptions | undefined =
      platformCa === undefined
        ? callerTls
        : { ...callerTls, ca: [...platformCa] };
    if (
      proxyEnvAppliesTo({
        url: parsed,
        ...(proxyEnv === undefined ? {} : { env: proxyEnv }),
      })
    ) {
      return fetch(url, {
        ...init,
        redirect: "manual",
        ...(tls === undefined ? {} : ({ tls } as object)),
      });
    }
    return pinnedHttpRequest({
      url,
      init,
      addresses,
      denyCidrs,
      ...(tls === undefined ? {} : { tls }),
    });
  };

  const follow = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    let currentUrl = resolveInputUrl(input);
    // The init evolves across hops: a 303 (and a 301/302) rewrites the next
    // request to GET with no body; a 307/308 replays method + body verbatim.
    let currentInit: RequestInit = { ...init };

    for (let hop = 0; hop <= maxRedirects; hop++) {
      let parsed: URL;
      try {
        parsed = new URL(currentUrl);
      } catch {
        throw new GuardedFetchError(`invalid URL: ${currentUrl}`);
      }
      if (!ALLOWED_SCHEMES.has(parsed.protocol)) {
        throw new GuardedFetchError(
          `scheme not allowed: ${parsed.protocol}`,
        );
      }
      let addresses: PinnedAddress[];
      try {
        ({ addresses } = await resolveAndValidateAddresses({
          host: parsed.hostname,
          denyCidrs,
          skipDenied,
          ...(lookupFn === undefined ? {} : { lookupFn }),
        }));
      } catch (error) {
        // Behind an egress proxy the proxy resolves the name, which may be one
        // this host cannot look up. A denied address is still refused.
        const leftToProxy =
          skipDenied &&
          !(error instanceof SsrfBlockedError) &&
          fetchImpl === undefined &&
          proxyEnvAppliesTo({
            url: parsed,
            ...(proxyEnv === undefined ? {} : { env: proxyEnv }),
          });
        if (!leftToProxy) {
          throw new GuardedFetchError(
            `refusing to fetch ${parsed.hostname}: ${String(error)}`,
          );
        }
        addresses = [];
      }

      const response = await issueHop({
        url: currentUrl,
        parsed,
        init: currentInit,
        addresses,
      });

      if (!isRedirect(response.status)) return response;

      const location = response.headers.get("location");
      if (!location) return response;

      // A redirect we could follow. If the follow budget is exhausted, either
      // hand the 3xx back unfollowed (no-follow mode: `maxRedirects === 0`) or
      // fail as a redirect loop / too-deep chain (`maxRedirects > 0`).
      if (hop >= maxRedirects) {
        if (maxRedirects === 0) return response;
        throw new GuardedFetchError(`too many redirects (> ${maxRedirects})`);
      }

      await response.body?.cancel();
      const nextUrlParsed = new URL(location, currentUrl);
      // Compute the next hop's request per the redirect status BEFORE reassigning
      // currentUrl, so a non-replayable-body 307/308 fails with a clear error.
      currentInit = nextRequestInit({ init: currentInit, status: response.status });
      // Strip credential headers when the redirect crosses to a DIFFERENT origin
      // (scheme + host + port). browsers and undici drop credentials on a
      // cross-origin redirect; a manual follower that forwards them verbatim
      // would replay a configured bearer / cookie to whatever host the target
      // redirects to (a redirecting scrape endpoint could exfiltrate it).
      if (parsed.origin !== nextUrlParsed.origin) {
        currentInit = stripCredentialHeaders(currentInit);
      }
      const nextUrl = nextUrlParsed.toString();
      logger.debug(`guarded fetch following redirect to ${nextUrl}`);
      currentUrl = nextUrl;
    }

    throw new GuardedFetchError(`too many redirects (> ${maxRedirects})`);
  };

  // The global `fetch` type is a callable with extra members (`.preconnect`) in
  // recent lib.dom typings; a caller only ever invokes it, so exposing the call
  // signature is sufficient.
  const guarded = async (input: RequestInfo | URL, init?: RequestInit) =>
    withBoundedBody({
      response: await follow(input, init),
      maxBytes: maxResponseBytes,
    });

  return guarded as unknown as typeof fetch;
}

function isRedirect(status: number): boolean {
  return (
    status === 301 ||
    status === 302 ||
    status === 303 ||
    status === 307 ||
    status === 308
  );
}

/**
 * Derive the next hop's `RequestInit` from the redirect status (fetch spec
 * behavior):
 *
 * - 303 -> the subsequent request becomes a GET with NO body (and the
 *   body-describing content headers dropped), unless the method was already
 *   GET or HEAD (a HEAD stays a HEAD).
 * - 301 / 302 -> a POST becomes a bodyless GET (the historical browser
 *   behavior the fetch spec codifies); every other method (GET, HEAD, PUT,
 *   PATCH, DELETE, ...) is replayed unchanged, exactly as native `fetch` does.
 *   Naively re-sending a POST's `{ ...init }` would replay the method and body
 *   to the redirect target, which is wrong.
 * - 307 / 308 -> method and body are preserved verbatim. A body that can only be
 *   read once (a `ReadableStream`) cannot be replayed on the next hop, so we fail
 *   with a clear {@link GuardedFetchError} instead of letting the underlying
 *   fetch throw a cryptic "body already used".
 */
function nextRequestInit({
  init,
  status,
}: {
  init: RequestInit;
  status: number;
}): RequestInit {
  const method = (init.method ?? "GET").toUpperCase();
  const toGet =
    (status === 303 && method !== "GET" && method !== "HEAD") ||
    ((status === 301 || status === 302) && method === "POST");
  if (toGet) return toBodylessGet(init);
  if (init.body !== undefined && init.body !== null) {
    assertReplayableBody(init.body);
  }
  return init;
}

/** Rewrite an init to a GET with no body and no body-describing headers. */
function toBodylessGet(init: RequestInit): RequestInit {
  const headers = new Headers(init.headers);
  headers.delete("content-type");
  headers.delete("content-length");
  headers.delete("content-encoding");
  const { body: _body, ...rest } = init;
  return { ...rest, method: "GET", headers };
}

/** Throw a clear error when a redirect would need to replay a one-shot body. */
function assertReplayableBody(body: RequestInit["body"]): void {
  if (
    typeof ReadableStream !== "undefined" &&
    body instanceof ReadableStream
  ) {
    throw new GuardedFetchError(
      "cannot follow a redirect that replays the request: the body is a stream and " +
        "cannot be replayed to the redirect target",
    );
  }
}

/**
 * Credential-bearing headers dropped when a redirect crosses origins. Matched
 * case-insensitively (a `Headers` normalizes names), so the forwarded init
 * never replays them to a different host.
 */
const CREDENTIAL_HEADERS = ["authorization", "proxy-authorization", "cookie"];

/**
 * Return an init with the credential headers removed. `init.headers` may be a
 * `Headers`, an entries array, or a record; normalizing through `new Headers`
 * once handles all three shapes and the case-insensitive delete.
 */
function stripCredentialHeaders(init: RequestInit): RequestInit {
  const headers = new Headers(init.headers);
  for (const name of CREDENTIAL_HEADERS) headers.delete(name);
  return { ...init, headers };
}

function resolveInputUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}
