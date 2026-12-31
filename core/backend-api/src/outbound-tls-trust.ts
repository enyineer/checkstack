/**
 * Platform-wide extra TLS trust for outbound requests (corporate
 * TLS-intercepting proxies, private CAs).
 *
 * `backend-api` is the foundation layer: it must not read settings. Instead it
 * holds a PROVIDER CALLBACK that the owning plugin (`outbound-proxy`) installs.
 * The callback reads the shared, durable store on every call (the plugin puts a
 * short shared-cache in front of it), so a certificate added on one pod is
 * trusted by every pod without a restart. This module keeps no certificate
 * data of its own.
 *
 * The extra certificates are ADDED to the default system roots, never a
 * replacement: a request that needs a public CA keeps working.
 *
 * @module
 */
import tls from "node:tls";
import { sharedState } from "@checkstack/common";

/** The proxy for calls to the public internet, as configured by the admin. */
export interface OutboundProxyConfig {
  proxyUrl?: string | undefined;
  noProxy?: string | undefined;
}

/** Reads the configured proxy (may carry credentials: never cache or log it). */
export type OutboundProxyProvider = () => Promise<OutboundProxyConfig>;

/** What the outbound-proxy plugin installed; one value for every copy. */
const providers = sharedState({
  key: "backend-api.outboundProviders",
  create: (): {
    proxy: OutboundProxyProvider | undefined;
    trust: OutboundTrustProvider | undefined;
  } => ({ proxy: undefined, trust: undefined }),
});

/** Install (or clear) the proxy provider. Called once by the outbound-proxy plugin. */
export function setOutboundProxyProvider(
  provider: OutboundProxyProvider | undefined,
): void {
  providers.proxy = provider;
}

/**
 * The configured proxy, read from the shared settings on every call (a proxy
 * URL is a secret, so it is not cached). A failing provider degrades to "no
 * configured proxy" (the `HTTPS_PROXY` environment still applies).
 */
export async function resolveOutboundProxy(): Promise<OutboundProxyConfig> {
  if (providers.proxy === undefined) return {};
  try {
    return await providers.proxy();
  } catch {
    return {};
  }
}

/** Returns the PEM certificates to trust in addition to the default roots. */
export type OutboundTrustProvider = () => Promise<readonly string[]>;

/**
 * Install (or clear, with `undefined`) the provider. Called once by the
 * outbound-proxy plugin in `init`.
 */
export function setOutboundTrustProvider(
  provider: OutboundTrustProvider | undefined,
): void {
  providers.trust = provider;
}

/**
 * The CA list for ONE outbound request: the default roots plus the configured
 * extras, or `undefined` when there are no extras (callers then keep the
 * runtime default untouched). A failing provider degrades to the default roots
 * (less trust, never more).
 */
export async function resolveOutboundCa(): Promise<string[] | undefined> {
  if (providers.trust === undefined) return undefined;
  let extra: readonly string[];
  try {
    extra = await providers.trust();
  } catch {
    return undefined;
  }
  if (extra.length === 0) return undefined;
  return [...tls.rootCertificates, ...extra];
}

const INSTALLED = Symbol.for("checkstack.outbound-tls-fetch");

type TlsAwareInit = RequestInit & { tls?: unknown };

/**
 * Make the process-wide `fetch` trust the extra certificates too.
 *
 * Most outbound HTTPS in the platform goes through a bare `fetch` (AI provider
 * SDKs, sign-in metadata, integrations, notification channels, GitOps
 * providers, secrets backends), so the guarded and external fetches alone
 * cannot cover them. The wrapper adds `tls: { ca }` (system roots plus the
 * configured certificates) to an `https:` request that does not set its own
 * `tls`, per request, so a change applies without a restart. Plain HTTP,
 * a request with an explicit `tls` option and a process without extras are
 * passed through untouched. Idempotent; returns a function that restores the
 * original `fetch` (for tests).
 */
export function installGlobalFetchTrust(): () => void {
  const original = globalThis.fetch;
  if ((original as unknown as Record<symbol, unknown>)[INSTALLED] === true) {
    return () => {};
  }
  const wrapped = async (
    input: RequestInfo | URL,
    init?: TlsAwareInit,
  ): Promise<Response> => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (!url.startsWith("https:") || init?.tls !== undefined) {
      return original(input, init);
    }
    const ca = await resolveOutboundCa();
    if (ca === undefined) return original(input, init);
    return original(input, { ...init, tls: { ca } } as RequestInit);
  };
  Object.assign(wrapped, original);
  (wrapped as unknown as Record<symbol, unknown>)[INSTALLED] = true;
  // eslint-disable-next-line checkstack/no-shared-process-test-pollution -- production wrapper, restored by the returned function, not test pollution
  globalThis.fetch = wrapped as unknown as typeof fetch;
  return () => {
    // eslint-disable-next-line checkstack/no-shared-process-test-pollution -- restores the original
    globalThis.fetch = original;
  };
}

/**
 * Config-migration helper for the per-configuration "Trust Checkstack's
 * certificates" option: sets `trustCheckstackCertificates: true` on a stored
 * config that does not carry the field yet (existing configs keep working
 * behind a corporate CA). Idempotent: an explicit value is never overwritten.
 */
export function withTrustCheckstackCertificates<T>(
  data: T,
): T & { trustCheckstackCertificates: boolean } {
  const record =
    typeof data === "object" && data !== null ? { ...data } : ({} as T);
  const existing: unknown = (record as Record<string, unknown>)
    .trustCheckstackCertificates;
  return {
    ...record,
    trustCheckstackCertificates:
      typeof existing === "boolean" ? existing : true,
  };
}

/**
 * The CA list for a client that opens its OWN TLS connection, honoring the
 * configuration's "Trust Checkstack's certificates" option: the default roots
 * plus the Trusted certificates when `trust` is on and extras exist, else
 * `undefined` (keep the client's default trust). Read per connection/run.
 */
export async function resolveOutboundCaIf({
  trust,
}: {
  trust: boolean | undefined;
}): Promise<string[] | undefined> {
  return trust === false ? undefined : resolveOutboundCa();
}
