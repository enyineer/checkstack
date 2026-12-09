import { RPCLink } from "@orpc/client/fetch";

/**
 * Sending the last batch when a page closes.
 *
 * A normal request started from `pagehide` / `visibilitychange: hidden` is
 * cancelled by the browser as the page goes away, so the final minute of
 * counters used to be lost. `fetch(..., { keepalive: true })` outlives the page
 * and, unlike `navigator.sendBeacon`, can carry the JSON content type, the
 * cookies (credentials) and the oRPC wire format the endpoint expects.
 *
 * The body is built by oRPC's own `RPCLink`, not by hand, so it can never
 * drift from what the regular client sends; only the transport differs.
 */

/** Sends one request to the plugin's API (cookies included). */
export type PluginFetch = (
  path: string,
  init?: RequestInit,
) => Promise<Response>;

/** The procedures the recorders send as a keepalive request. */
export type KeepaliveProcedure = "recordUiEvents" | "recordClientErrors";

/** Only used to build the request URL; the real origin comes from `pluginFetch`. */
const PLACEHOLDER_ORIGIN = "http://usage-reporting.invalid";

/**
 * A fire-and-forget sender for one procedure. Errors are swallowed: telemetry
 * is best effort and must never throw into a closing page.
 */
export function createKeepaliveSender({
  pluginId,
  procedure,
  pluginFetch,
}: {
  pluginId: string;
  procedure: KeepaliveProcedure;
  pluginFetch: PluginFetch;
}): (input: unknown) => void {
  const prefix = `/api/${pluginId}`;
  const link = new RPCLink({
    url: `${PLACEHOLDER_ORIGIN}${prefix}`,
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const path = new URL(request.url).pathname.slice(prefix.length);
      return pluginFetch(path, {
        method: request.method,
        headers: request.headers,
        body: await request.text(),
        keepalive: true,
      });
    },
  });
  return (input) => {
    try {
      link.call([procedure], input, { context: {} }).catch(() => {
        // Best effort.
      });
    } catch {
      // Best effort.
    }
  };
}

/**
 * Most batches one flush may send. A keepalive request body is limited (64 KiB
 * across all in-flight keepalive requests), and a batch is a few KiB at most.
 */
export const MAX_KEEPALIVE_BATCHES = 3;

/**
 * Drain the batcher and send what it holds. Draining is destructive, so the
 * same data is never sent twice: when `pagehide`, `visibilitychange` and the
 * unmount cleanup all fire for one closing page, only the first one finds
 * anything to send.
 */
export function flushPending<T>({
  drain,
  send,
  maxBatches = MAX_KEEPALIVE_BATCHES,
}: {
  drain: () => T | undefined;
  send: (batch: T) => void;
  maxBatches?: number;
}): number {
  let sent = 0;
  while (sent < maxBatches) {
    const batch = drain();
    if (batch === undefined) break;
    send(batch);
    sent += 1;
  }
  return sent;
}
