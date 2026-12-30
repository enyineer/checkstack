/**
 * Security headers of everything this process serves outside the API: the app's
 * HTML, static files, the user guide and well-known documents. `/api` and
 * `/rest` set a stricter set of their own, which is left as it is.
 */
import type { Context, MiddlewareHandler } from "hono";

export function createSecurityHeadersMiddleware({
  isFrameable,
}: {
  /** True for a surface another site may show in a frame. */
  isFrameable: (c: Context) => Promise<boolean>;
}): MiddlewareHandler {
  return async (c, next) => {
    await next();
    const { headers } = c.res;
    if (!headers.has("X-Content-Type-Options")) {
      headers.set("X-Content-Type-Options", "nosniff");
    }
    if (!headers.has("Referrer-Policy")) {
      headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    }
    // A response with its own policy decided about framing itself.
    if (headers.has("Content-Security-Policy")) return;
    if (await isFrameable(c)) return;
    headers.set("X-Frame-Options", "DENY");
    headers.set("Content-Security-Policy", "frame-ancestors 'none'");
  };
}
