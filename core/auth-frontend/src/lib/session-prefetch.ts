/**
 * Start `/api/auth/get-session` BEFORE the app's module graph loads.
 *
 * The session used to be requested only when `SessionProvider` first rendered,
 * i.e. after the App chunk ran and queued ~370 plugin module fetches ahead of
 * it, so on a slow link nav, access rules and every API call waited tens of
 * seconds on it. The build injects a tiny inline script (see
 * `buildSessionPrefetchScript`, wired by `core/frontend/src/build/boot-hints`)
 * that fires the request at HTML parse time and parks the promise on a global.
 * The auth client's `fetch` ({@link prefetchAwareFetch}) hands that SAME
 * response to better-auth's first `get-session` call, so it stays ONE request.
 *
 * Safety:
 * - The script does nothing on public surfaces (custom-domain host or a
 *   backend-advertised public path prefix), so a status page never touches the
 *   session; and it only runs same-origin.
 * - The prefetch is consumed at most once and expires after
 *   {@link SESSION_PREFETCH_MAX_AGE_MS}, so a later refetch (after sign-in or
 *   sign-out) always goes to the network.
 * - It carries no user data in the HTML: the response only ever reaches the
 *   page's own auth client.
 *
 * Only `zod` is imported (a regular dependency): the Vite config imports this
 * module by relative path for the inline script text.
 */

import { z } from "zod";

/** The `window` property the inline script parks the prefetch on. */
export const SESSION_PREFETCH_GLOBAL = "__CHECKSTACK_SESSION_PREFETCH__";

/** Path better-auth requests the session from (under `basePath`). */
export const SESSION_PATH = "/api/auth/get-session";

/** A prefetch older than this is ignored (a refetch must hit the network). */
export const SESSION_PREFETCH_MAX_AGE_MS = 30_000;

/** What the inline script parks on {@link SESSION_PREFETCH_GLOBAL}. */
const sessionPrefetchSchema = z.object({
  url: z.string(),
  at: z.number(),
  promise: z.custom<Promise<Response | undefined>>(
    (value) => value instanceof Promise,
  ),
});
export type SessionPrefetch = z.infer<typeof sessionPrefetchSchema>;

/**
 * The inline script (ES5, no dependencies) that starts the prefetch. Runs after
 * the backend-injected `window.__CHECKSTACK_BOOTSTRAP__` and before the app
 * module executes. Silent no-op whenever any precondition is missing.
 */
export function buildSessionPrefetchScript(): string {
  return String.raw`(function(){try{
var b=window.__CHECKSTACK_BOOTSTRAP__;
if(!b||!b.config||b.config.publicHost||!b.config.baseUrl)return;
var p=location.pathname,pre=b.config.publicPathPrefixes||[];
for(var i=0;i<pre.length;i++){if(p===pre[i]||p.indexOf(pre[i]+"/")===0)return}
var url=String(b.config.baseUrl).replace(/\/+$/,"")+"${SESSION_PATH}";
if(new URL(url,location.href).origin!==location.origin)return;
window.${SESSION_PREFETCH_GLOBAL}={url:url,at:Date.now(),promise:fetch(url,{credentials:"include"}).then(function(r){return r},function(){return undefined})};
}catch(e){}})();`;
}

/** Take the parked prefetch for `url` (once), or `undefined`. */
export function takeSessionPrefetch({
  url,
  now = Date.now(),
  target = globalThis,
}: {
  url: string;
  now?: number;
  target?: object;
}): SessionPrefetch | undefined {
  const parked = sessionPrefetchSchema.safeParse(
    Reflect.get(target, SESSION_PREFETCH_GLOBAL),
  );
  if (!parked.success) return undefined;
  // One shot: whoever asks first owns it; every later call hits the network.
  Reflect.deleteProperty(target, SESSION_PREFETCH_GLOBAL);
  const { data } = parked;
  if (data.url !== url) return undefined;
  if (now - data.at > SESSION_PREFETCH_MAX_AGE_MS) return undefined;
  return data;
}

/** A session request without an answer counts as failed after this long. */
export const SESSION_TIMEOUT_MS = 30_000;

function withTimeout({
  signal,
  timeoutMs,
}: {
  signal: AbortSignal | null | undefined;
  timeoutMs: number;
}): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

/** `promise`, or a rejection when the signal ends first. */
function untilAborted<T>({
  promise,
  signal,
}: {
  promise: Promise<T>;
  signal: AbortSignal;
}): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, { once: true });
    promise
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/**
 * A `fetch` for the auth client: the first plain GET of the session endpoint is
 * answered from the prefetch (when there is a usable one); everything else, and
 * a failed prefetch, goes to the network. A session request that gets no answer
 * is given up, so the caller learns of it and can ask again.
 */
export function prefetchAwareFetch({
  baseFetch = ((input, init) => globalThis.fetch(input, init)) as typeof fetch,
  take = takeSessionPrefetch,
  timeoutMs = SESSION_TIMEOUT_MS,
}: {
  baseFetch?: typeof fetch;
  take?: typeof takeSessionPrefetch;
  timeoutMs?: number;
} = {}): typeof fetch {
  return (async (input, init) => {
    const method = (
      init?.method ?? (input instanceof Request ? input.method : "GET")
    ).toUpperCase();
    const url = requestUrl(input);
    if (method === "GET" && url.endsWith(SESSION_PATH)) {
      const signal = withTimeout({ signal: init?.signal, timeoutMs });
      const parked = take({ url });
      if (parked) {
        const response = await untilAborted({ promise: parked.promise, signal });
        if (response) return response;
      }
      return baseFetch(input, { ...init, signal });
    }
    return baseFetch(input, init);
  }) as typeof fetch;
}
