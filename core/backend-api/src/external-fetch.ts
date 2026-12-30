/**
 * `createExternalFetch`: a fetch for calls to the PUBLIC INTERNET from a
 * backend plugin.
 *
 * It exists because `coreServices.fetch` is for internal, service-to-service
 * calls: it adds the internal service JWT `Authorization` header, which must
 * never leave for a third-party endpoint. This helper adds no Checkstack auth
 * header, applies the configured egress proxy (or the `HTTPS_PROXY` /
 * `NO_PROXY` environment), and enforces a timeout.
 *
 * @module
 */
import { DEFAULT_MAX_RESPONSE_BYTES, withBoundedBody } from "./response-cap";
import { resolveOutboundCa, resolveOutboundProxy } from "./outbound-tls-trust";
import { noProxyExempts, proxyEnvAppliesTo, type ProxyEnv } from "./egress-proxy-env";

/** What {@link createExternalFetch} takes. */
export interface CreateExternalFetchOptions {
  /** The proxy URL for public-internet calls; empty means "no configured proxy". */
  proxyUrl?: string;
  /** Comma/space-separated hosts that bypass `proxyUrl`. */
  noProxy?: string;
  /** The `User-Agent` header to set (when the caller does not set one). */
  userAgent?: string;
  /** Request timeout in ms (default 10s). */
  timeoutMs?: number;
  /** Most of an answer that may be read (default 32 MiB). */
  maxResponseBytes?: number;
  /** The environment to read the proxy fallback from (injectable for tests). */
  env?: ProxyEnv;
}

/** The fetch option Bun adds on top of the standard `RequestInit`. */
type BunFetchInit = RequestInit & {
  proxy?: string;
  tls?: { ca: string[] };
};

/** A fetch that never carries a Checkstack auth header. */
export type ExternalFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

function toUrl(input: RequestInfo | URL): URL {
  if (typeof input === "string") return new URL(input);
  if (input instanceof URL) return input;
  return new URL(input.url);
}

function envProxyValue({
  url,
  env,
}: {
  url: URL;
  env: ProxyEnv;
}): string | undefined {
  const https = (env.HTTPS_PROXY ?? env.https_proxy ?? "").trim();
  const http = (env.HTTP_PROXY ?? env.http_proxy ?? "").trim();
  return url.protocol === "https:" ? https || http : http;
}

/**
 * The proxy that applies to `url`: the configured one (unless `noProxy`
 * exempts the host), else the `HTTPS_PROXY` / `HTTP_PROXY` environment.
 * `source` says which; `proxy` is undefined when the request goes direct.
 */
export function resolveEgressProxy({
  url,
  proxyUrl,
  noProxy,
  env = process.env,
}: {
  url: URL;
  proxyUrl: string | undefined;
  noProxy: string | undefined;
  env?: ProxyEnv;
}): { proxy: string | undefined; source: "settings" | "environment" | "none" } {
  const proxy = resolveProxy({ url, proxyUrl, noProxy, env });
  if (proxy === undefined) return { proxy: undefined, source: "none" };
  const configured = proxyUrl?.trim();
  return {
    proxy,
    source: configured !== undefined && configured !== "" ? "settings" : "environment",
  };
}

function resolveProxy({
  url,
  proxyUrl,
  noProxy,
  env,
}: {
  url: URL;
  proxyUrl: string | undefined;
  noProxy: string | undefined;
  env: ProxyEnv;
}): string | undefined {
  const configured = proxyUrl?.trim();
  if (configured !== undefined && configured !== "") {
    if (
      noProxy !== undefined &&
      noProxy.trim() !== "" &&
      noProxyExempts({ noProxy, url })
    ) {
      return undefined;
    }
    return configured;
  }
  // No configured proxy: fall back to the standard environment variables.
  if (!proxyEnvAppliesTo({ url, env })) return undefined;
  return envProxyValue({ url, env });
}

/**
 * Build a fetch for public-internet calls. It never adds a Checkstack auth
 * header, applies the proxy through Bun's `proxy` option (falling back to the
 * `HTTPS_PROXY` / `NO_PROXY` environment) and enforces `timeoutMs`.
 */
export function createExternalFetch({
  proxyUrl,
  noProxy,
  userAgent,
  timeoutMs = 10_000,
  maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES,
  env = process.env,
}: CreateExternalFetchOptions = {}): ExternalFetch {
  return async (input, init = {}) => {
    const url = toUrl(input);
    const headers = new Headers(init.headers);
    if (userAgent !== undefined && !headers.has("user-agent")) {
      headers.set("user-agent", userAgent);
    }
    // Without an explicit proxy, use the one configured in Settings > Outbound
    // network (read per call), else the HTTPS_PROXY / NO_PROXY environment.
    const configured =
      proxyUrl === undefined && noProxy === undefined
        ? await resolveOutboundProxy()
        : { proxyUrl, noProxy };
    const proxy = resolveProxy({
      url,
      proxyUrl: configured.proxyUrl,
      noProxy: configured.noProxy,
      env,
    });
    const signal = init.signal ?? AbortSignal.timeout(timeoutMs);
    // Extra trusted certificates (Settings > Outbound network), per request.
    const ca = url.protocol === "https:" ? await resolveOutboundCa() : undefined;
    const requestInit: BunFetchInit = {
      ...init,
      headers,
      signal,
      ...(proxy === undefined ? {} : { proxy }),
      ...(ca === undefined ? {} : { tls: { ca } }),
    };
    return withBoundedBody({
      response: await fetch(input, requestInit),
      maxBytes: maxResponseBytes,
    });
  };
}
