import { RpcApi } from "@checkstack/frontend-api";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { type ClientDefinition, type InferClient } from "@checkstack/common";
import {
  buildVersionedApiPath,
  clientDefinitionVersion,
  getDeclaredClientApiVersion,
  versionApiUrl,
} from "@checkstack/common/host";

/**
 * Rewrite an outgoing `/api/<pluginId>/<procedure>` request to the versioned
 * path of the contract the plugin's client definition was built against
 * (`/api/<pluginId>/v<N>/<procedure>`). Requests that are not under `/api`, or
 * already carry a version, pass through untouched.
 *
 * The body of a re-addressed `Request` is BUFFERED, never re-wrapped as a
 * stream: `new Request(url, request)` carries the original body over as a
 * `ReadableStream`, which browsers treat as a streaming upload. Chrome only
 * sends those over HTTP/2, so on a plain HTTP/1.1 origin every RPC POST failed
 * with `net::ERR_ALPN_NEGOTIATION_FAILED` (Bun's fetch accepts it, so unit
 * tests could not see it).
 */
export async function versionRequest({
  input,
  apiBasePath,
}: {
  input: RequestInfo | URL;
  apiBasePath: string;
}): Promise<RequestInfo | URL> {
  if (input instanceof Request) {
    const url = new URL(input.url);
    const next = versionApiUrl({ url, apiBasePath });
    if (next === url) return input;
    const hasBody = input.method !== "GET" && input.method !== "HEAD";
    return new Request(next, {
      method: input.method,
      headers: input.headers,
      body: hasBody ? await input.arrayBuffer() : undefined,
      credentials: input.credentials,
      signal: input.signal,
      cache: input.cache,
      redirect: input.redirect,
      referrer: input.referrer,
      referrerPolicy: input.referrerPolicy,
      integrity: input.integrity,
      keepalive: input.keepalive,
      mode: input.mode,
    });
  }
  if (input instanceof URL) {
    return versionApiUrl({ url: input, apiBasePath });
  }
  return input;
}

export class CoreRpcApi implements RpcApi {
  public client: unknown;
  private pluginClientCache: Map<string, unknown> = new Map();
  private readonly baseUrl: string;

  constructor(baseUrl: string = "http://localhost:3000") {
    this.baseUrl = baseUrl;
    // The shared root client is keyed by pluginId (the TanStack Query utils and
    // their `[pluginId]` query keys are built on that shape). Each request is
    // routed to the plugin's declared contract version by `versionRequest`.
    const apiBasePath = new URL(`${baseUrl}/api`, "http://localhost").pathname;
    const link = new RPCLink({
      url: `${baseUrl}/api`,
      fetch: async (input: RequestInfo | URL, init?: RequestInit) =>
        fetch(await versionRequest({ input, apiBasePath }), {
          ...init,
          credentials: "include",
        }),
    });

    this.client = createORPCClient(link);
  }

  forPlugin<T extends ClientDefinition>(def: T): InferClient<T> {
    const { pluginId } = def;
    const version = clientDefinitionVersion({ def });
    const cacheKey = `${pluginId}@${version}`;
    if (!this.pluginClientCache.has(cacheKey)) {
      if (version === getDeclaredClientApiVersion({ pluginId })) {
        this.pluginClientCache.set(
          cacheKey,
          (this.client as Record<string, unknown>)[pluginId],
        );
      } else {
        // A definition built against a different version than the plugin's
        // declared one (a side-by-side migration): address it explicitly.
        const link = new RPCLink({
          url: `${this.baseUrl}${buildVersionedApiPath({ prefix: "/api", pluginId, version })}`,
          fetch: (input: RequestInfo | URL, init?: RequestInit) =>
            fetch(input, { ...init, credentials: "include" }),
        });
        this.pluginClientCache.set(cacheKey, createORPCClient(link));
      }
    }
    return this.pluginClientCache.get(cacheKey) as InferClient<T>;
  }
}
