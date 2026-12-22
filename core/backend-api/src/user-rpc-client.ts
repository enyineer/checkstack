/**
 * USER-SCOPED cross-plugin RPC: build an `RpcClient` that re-enters the live
 * router AS the calling user - forwarding ONLY their session cookie and/or
 * bearer Authorization - never as a trusted service principal. Any
 * cross-plugin read made through it is subject to the CALLER'S own access
 * (RBAC + team grants), so "cannot expose what you cannot see" gates
 * (catalog readability on system links, satellite binding auth, AI deferred
 * tool routing, status-page publish) cannot silently widen a principal.
 *
 * Fail-closed by construction: if the request carries no forwardable auth
 * headers, the re-entered call runs ANONYMOUS and every authenticated
 * procedure rejects - a missing identity can never degrade to a service
 * principal.
 *
 * This is the ONE shared implementation (it used to exist as near-verbatim
 * copies in ai-backend, status-page-backend, telemetry-backend and the
 * stream plugins); a hardening change to header forwarding lands here once.
 */

import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import {
  buildVersionedApiPath,
  clientDefinitionVersion,
} from "@checkstack/common";
import { correlationHeaders } from "./correlation-context";
import { createInstanceFetch } from "./instance-fetch";
import type { RpcClient } from "./types";

/**
 * Build an `RpcClient` whose `forPlugin(def)` addresses the VERSIONED path of
 * the contract the definition was built against
 * (`${baseUrl}/api/<pluginId>/v<N>`). One oRPC link per `(plugin, version)`,
 * cached. Every backend RPC client (trusted service, app-principal, user
 * scoped) is built through this so version routing lives in one place, and so
 * does the rule that a credential never leaves this instance
 * (`createInstanceFetch`).
 */
export function createVersionedRpcClient({
  baseUrl,
  authHeaders,
  send,
}: {
  baseUrl: string;
  /** The credential, asked for once per request (a token may be short-lived). */
  authHeaders?: () => Promise<Record<string, string>>;
  /** Injectable for tests. */
  send?: (request: Request) => Promise<Response>;
}): RpcClient {
  const instanceFetch = createInstanceFetch({ baseUrl, authHeaders, send });
  const cache = new Map<string, unknown>();
  return {
    forPlugin(def) {
      const version = clientDefinitionVersion({ def });
      const key = `${def.pluginId}@${version}`;
      if (!cache.has(key)) {
        const link = new RPCLink({
          url: `${baseUrl}${buildVersionedApiPath({ prefix: "/api", pluginId: def.pluginId, version })}`,
          fetch: instanceFetch,
          headers: () => correlationHeaders(),
        });
        cache.set(key, createORPCClient(link));
      }
      // Typing is provided by the RpcClient interface (InferClient<T>); the
      // cast is the untyped-transport boundary every RpcClient crosses.
      return cache.get(key) as never;
    },
  };
}

/**
 * Extract ONLY the forwardable auth headers (session cookie + bearer
 * Authorization) from a request's `Headers` view (e.g. the oRPC handler's
 * `context.requestHeaders`). Nothing else is ever forwarded - hop-by-hop and
 * infrastructure headers must not leak into the loopback call.
 */
export function forwardableAuthHeadersFrom(
  headers: Headers | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  const cookie = headers.get("cookie");
  if (cookie) out.cookie = cookie;
  const authorization = headers.get("authorization");
  if (authorization) out.authorization = authorization;
  return out;
}

/**
 * Build the caller-scoped client over the internal URL (`${internalUrl}/api`).
 */
export function createUserScopedRpcClient({
  internalUrl,
  forwardHeaders,
}: {
  internalUrl: string;
  forwardHeaders: Record<string, string>;
}): RpcClient {
  return createVersionedRpcClient({
    baseUrl: internalUrl,
    authHeaders: async () => forwardHeaders,
  });
}
