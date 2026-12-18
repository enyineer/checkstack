import { resolveEgressProxy } from "@checkstack/backend-api/host";
import tls from "node:tls";
import { extractErrorMessage } from "@checkstack/common";

import { planCandidates, sameOrigin } from "@checkstack/outbound-proxy-common";
import type { PlannedCandidate } from "@checkstack/outbound-proxy-common";
import type { NetworkConfig } from "./network-config";

/** The part of Bun's `fetch` options this transport uses. */
type BunInit = RequestInit & { proxy?: string; tls?: { ca: string[] } };

export type FetchLike = (input: string, init: BunInit) => Promise<Response>;

/** Most redirects one request follows (a mirror often redirects to a CDN). */
const MAX_REDIRECTS = 5;

/** A request that failed, with whether a proxy sat in its path. */
export class TransportFailure extends Error {
  readonly viaProxy: boolean;
  readonly original: unknown;
  constructor({
    original,
    viaProxy,
  }: {
    original: unknown;
    viaProxy: boolean;
  }) {
    super(extractErrorMessage(original));
    this.name = "TransportFailure";
    this.original = original;
    this.viaProxy = viaProxy;
  }
}

/** One HTTP request through the configured proxy and trust. */
export interface TransportRequest {
  url: string;
  method: "GET" | "HEAD";
  headers: Record<string, string>;
  signal: AbortSignal | undefined;
  /**
   * Header names that carry credentials for the FIRST URL's origin: dropped
   * as soon as a redirect leaves that origin.
   */
  credentialHeaders: readonly string[];
}

/**
 * Issue a request: the proxy (settings, else environment), the extra trusted
 * certificates, manual redirect following that strips credentials on a
 * cross-origin hop. Never buffers the body.
 */
export function createTransport({
  fetchImpl = fetch as unknown as FetchLike,
  env = process.env,
}: {
  fetchImpl?: FetchLike;
  env?: Readonly<Record<string, string | undefined>>;
} = {}) {
  return {
    async request({
      config,
      request,
    }: {
      config: NetworkConfig;
      request: TransportRequest;
    }): Promise<{ response: Response; viaProxy: boolean; finalUrl: string }> {
      let url = request.url;
      let headers = { ...request.headers };
      let viaProxy = false;
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        const parsed = new URL(url);
        const { proxy } = resolveEgressProxy({
          url: parsed,
          proxyUrl: config.proxyUrl,
          noProxy: config.noProxy,
          env,
        });
        viaProxy = proxy !== undefined;
        const ca =
          parsed.protocol === "https:" && config.trustedPem.length > 0
            ? [...tls.rootCertificates, ...config.trustedPem]
            : undefined;
        let response: Response;
        try {
          response = await fetchImpl(url, {
            method: request.method,
            headers,
            redirect: "manual",
            ...(request.signal === undefined ? {} : { signal: request.signal }),
            ...(proxy === undefined ? {} : { proxy }),
            ...(ca === undefined ? {} : { tls: { ca } }),
          });
        } catch (error) {
          throw new TransportFailure({ original: error, viaProxy });
        }
        const location = response.headers.get("location");
        const redirect =
          response.status >= 300 && response.status < 400 && location !== null;
        if (!redirect) return { response, viaProxy, finalUrl: url };
        await response.body?.cancel();
        const next = new URL(location, url).toString();
        if (!sameOrigin({ a: request.url, b: next })) {
          headers = Object.fromEntries(
            Object.entries(headers).filter(
              ([name]) =>
                !request.credentialHeaders.some(
                  (credential) =>
                    credential.toLowerCase() === name.toLowerCase(),
                ),
            ),
          );
        }
        url = next;
      }
      throw new Error(`Too many redirects (more than ${MAX_REDIRECTS}).`);
    },
  };
}

export type Transport = ReturnType<typeof createTransport>;

/** The candidate list for a URL under a configuration. */
export function candidatesFor({
  url,
  config,
}: {
  url: string;
  config: NetworkConfig;
}): PlannedCandidate[] {
  return planCandidates({
    url,
    rules: config.rules,
    allowDirectFallback: config.allowDirectFallback,
  });
}
