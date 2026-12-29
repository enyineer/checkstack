import type { MiddlewareHandler } from "hono";
import { matchPublicRequest, type PublicHostRegistry } from "./registry";
import { classifyPublicHostRequest, isBlocked } from "./routing";

/**
 * Hono middleware enforcing the public custom-domain lockdown. On a request
 * for a host (`Host` or `X-Forwarded-Host`) that resolves to a configured public surface, it 404s everything
 * outside that surface's allow-list (see {@link classifyPublicHostRequest});
 * requests on the primary host or any unknown host pass through unchanged.
 *
 * Extracted as a factory (rather than inlined in the server) so the decision —
 * the actual isolation boundary — is unit-testable with a fake registry.
 */
export function createHostRoutingMiddleware({
  registry,
  primaryHost,
}: {
  registry: Pick<PublicHostRegistry, "resolve">;
  primaryHost: string | null;
}): MiddlewareHandler {
  return async (c, next) => {
    const found = await matchPublicRequest({
      registry,
      primaryHost,
      header: (name) => c.req.header(name),
    });
    if (!found) return next(); // primary or unknown host
    const kind = classifyPublicHostRequest({
      path: c.req.path,
      allowedApiPaths: found.match.allowedApiPaths,
    });
    if (isBlocked(kind)) return c.notFound();
    return next();
  };
}
