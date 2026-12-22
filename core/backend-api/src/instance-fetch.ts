/**
 * The one fetch that may carry a Checkstack credential (a service token, an
 * application or user token, the caller's session cookie). It only talks to
 * THIS instance: a request to another origin is refused before the credential is
 * read, and a redirect to another host is never followed. A service token grants
 * full access, so it must not reach a third party even when a plugin's handler
 * answers with a redirect.
 *
 * Host-internal: plugins get it as `coreServices.fetch.forPlugin(id)` and
 * `coreServices.rpcClient`, which take no URL. For another host they use
 * `outboundNetworkRef` / `createExternalFetch`, which add no credential.
 */

import { correlationHeaders } from "./correlation-context";

const MAX_REDIRECTS = 5;

export type InstanceFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export function createInstanceFetch({
  baseUrl,
  authHeaders,
  send = (request) => fetch(request),
}: {
  /** The address of this instance (`INTERNAL_URL`). */
  baseUrl: string;
  /** The credential of ONE request; called after the target was checked. */
  authHeaders?: () => Promise<Record<string, string>>;
  /** Injectable for tests. */
  send?: (request: Request) => Promise<Response>;
}): InstanceFetch {
  const { origin, hostname } = new URL(baseUrl);

  return async (input, init) => {
    const target = new URL(
      input instanceof Request ? input.url : String(input),
      baseUrl,
    );
    if (target.origin !== origin) {
      throw new Error(
        `Refused to send a Checkstack credential to ${target.origin}: this client only calls this instance (${origin}). ` +
          `For another host use the outbound network service (outboundNetworkRef), which adds no credential.`,
      );
    }
    const base = new Request(
      input instanceof Request ? input : target.toString(),
      init,
    );
    const headers = new Headers(base.headers);
    // The request keeps its id across plugins (`x-correlation-id`).
    const added = { ...correlationHeaders(), ...(await authHeaders?.()) };
    for (const [name, value] of Object.entries(added)) headers.set(name, value);

    let request = new Request(base, { headers, redirect: "manual" });
    for (let hop = 0; ; hop++) {
      const response = await send(request);
      const location = response.headers.get("location");
      const redirected = response.status >= 300 && response.status < 400;
      if (!redirected || location === null) return response;
      const next = new URL(location, request.url);
      if (next.hostname !== hostname) {
        throw new Error(
          `This instance answered ${new URL(request.url).pathname} with a redirect to ${next.origin}. ` +
            `It was not followed, because the request carries a Checkstack credential.`,
        );
      }
      // Only a request without a body can be sent again.
      if (request.method !== "GET" && request.method !== "HEAD") return response;
      if (hop >= MAX_REDIRECTS) {
        throw new Error(`Too many redirects from ${baseUrl}.`);
      }
      request = new Request(next.toString(), {
        method: request.method,
        headers,
        signal: request.signal,
        redirect: "manual",
      });
    }
  };
}
