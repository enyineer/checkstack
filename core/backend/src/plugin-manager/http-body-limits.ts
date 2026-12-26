import { pluginError } from "@checkstack/common/host";
import { DEFAULT_MAX_REQUEST_BODY_BYTES } from "@checkstack/backend-api";

type HttpHandler = (req: Request) => Promise<Response>;

/**
 * Body size limits that plugin HTTP handlers opted into
 * (`registerHttpHandler(handler, path, { maxBodyBytes })`). Keyed by the handler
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

/**
 * The largest body `pathname` accepts: what the longest-prefix plugin handler
 * opted into (never below the default), else the platform default.
 */
export function bodyLimitFor({
  handlers,
  pathname,
}: {
  handlers: ReadonlyMap<string, HttpHandler>;
  pathname: string;
}): number {
  let best: { length: number; limit: number } | undefined;
  for (const [path, handler] of handlers) {
    if (!pathname.startsWith(path)) continue;
    if (best && path.length < best.length) continue;
    best = {
      length: path.length,
      limit: limits.get(handler) ?? DEFAULT_MAX_REQUEST_BODY_BYTES,
    };
  }
  return Math.max(
    best?.limit ?? DEFAULT_MAX_REQUEST_BODY_BYTES,
    DEFAULT_MAX_REQUEST_BODY_BYTES,
  );
}
