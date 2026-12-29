import { pluginError } from "@checkstack/common/host";
import { DEFAULT_MAX_REQUEST_BODY_BYTES } from "@checkstack/backend-api/host";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";

type HttpHandler = (req: Request) => Promise<Response>;

/**
 * Body size limits that plugin HTTP handlers opted into
 * (`registerHttpHandler({ handler, path, maxBodyBytes })`). Keyed by the handler
 * so the existing handler map (and its teardown) stays the only registry.
 */
const limits = new WeakMap<HttpHandler, number>();

export function setHandlerBodyLimit({
  handler,
  maxBodyBytes,
}: {
  handler: HttpHandler;
  maxBodyBytes: number | undefined;
}): void {
  if (maxBodyBytes === undefined) return;
  if (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes < 1) {
    throw pluginError({ code: "CSP506", message: `maxBodyBytes must be a positive integer, got ${maxBodyBytes}.` });
  }
  limits.set(handler, maxBodyBytes);
}

/** The largest plugin bundle the platform accepts as an upload. */
export const MAX_PLUGIN_UPLOAD_BYTES = 128 * 1024 * 1024;

/** Core routes that are neither a procedure nor a plugin handler and take a file. */
const CORE_UPLOAD_PATHS = new Set(["/api/pluginmanager/upload-tarball"]);

/**
 * The largest body `pathname` accepts: what the longest-prefix plugin handler
 * declared, else the default. A handler that declared none gets the same small
 * default as a procedure, so forgetting the option can never open a path up.
 */
export function bodyLimitFor({
  handlers,
  pathname,
}: {
  handlers: ReadonlyMap<string, HttpHandler>;
  pathname: string;
}): number {
  // A discovery document takes no body worth more than the default.
  if (pathname.startsWith("/.well-known/")) return DEFAULT_MAX_REQUEST_BODY_BYTES;
  if (CORE_UPLOAD_PATHS.has(pathname)) return MAX_PLUGIN_UPLOAD_BYTES;
  let best: { length: number; limit: number } | undefined;
  for (const [path, handler] of handlers) {
    if (!pathname.startsWith(path)) continue;
    if (best && path.length < best.length) continue;
    best = {
      length: path.length,
      limit: limits.get(handler) ?? DEFAULT_MAX_REQUEST_BODY_BYTES,
    };
  }
  return best?.limit ?? DEFAULT_MAX_REQUEST_BODY_BYTES;
}

/**
 * Refuses a body over `limitFor(pathname)`: a declared length before a byte is
 * read, a chunked body as soon as it is over.
 */
export function createBodyLimitMiddleware({
  limitFor,
}: {
  limitFor: (pathname: string) => number;
}): MiddlewareHandler {
  return (c, next) =>
    bodyLimit({
      maxSize: limitFor(new URL(c.req.raw.url).pathname),
      onError: (context) => context.json({ error: "Payload Too Large" }, 413),
    })(c, next);
}
