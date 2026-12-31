import { pluginError } from "@checkstack/common/host";
import { trimTrailingSlashes } from "@checkstack/common";

/**
 * Root-level `/.well-known/*` handlers contributed by plugins through
 * `RpcService.registerWellKnownHandler`. They share the plugin HTTP handler map
 * (keyed by full path) and are dispatched by the backend's `/.well-known/*`
 * route.
 */
export const WELL_KNOWN_PREFIX = "/.well-known";

type HttpHandler = (req: Request) => Promise<Response>;

/** Full handler-map key for a path relative to `/.well-known`. */
export function wellKnownHandlerKey({ path }: { path: string }): string {
  const relative = trimTrailingSlashes(path.replace(/^\/+/, ""));
  if (!relative || relative.split("/").some((seg) => seg === ".." || seg === ".")) {
    throw pluginError({ code: "CSP506", message: `Invalid well-known path: "${path}"` });
  }
  return `${WELL_KNOWN_PREFIX}/${relative}`;
}

/**
 * Longest-prefix match of a request path against the registered well-known
 * handlers. A handler registered at `/.well-known/foo` serves `/.well-known/foo`
 * and its path-suffixed variants (`/.well-known/foo/<resource-path>`, as
 * RFC 8414 / RFC 9728 discovery requires) but never `/.well-known/foobar`.
 */
export function matchWellKnownHandler({
  handlers,
  pathname,
}: {
  handlers: ReadonlyMap<string, HttpHandler>;
  pathname: string;
}): HttpHandler | undefined {
  if (!pathname.startsWith(`${WELL_KNOWN_PREFIX}/`)) return undefined;
  let best: { key: string; handler: HttpHandler } | undefined;
  for (const [key, handler] of handlers) {
    if (!key.startsWith(`${WELL_KNOWN_PREFIX}/`)) continue;
    const matches = pathname === key || pathname.startsWith(`${key}/`);
    if (matches && (!best || key.length > best.key.length)) {
      best = { key, handler };
    }
  }
  return best?.handler;
}
