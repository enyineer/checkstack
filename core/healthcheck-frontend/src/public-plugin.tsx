import { createFrontendPlugin } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/healthcheck-common";
import { healthStatusPageExtensions } from "./status-page/extensions";

/**
 * The LEAN entry the public status-page bundle loads as a Module Federation
 * remote (`vite.config.ts` exposes this as `./plugin`). It contributes ONLY the
 * health status-widget renderers (banner, system health, group status, uptime):
 * no admin routes, no dashboard slots, no editors. The lean public bundle (and
 * the custom-domain one) loads no plugin up front, so this is how a published
 * page gets its healthcheck widgets drawn.
 *
 * The admin app bundles the FULL plugin (`index.tsx`), which carries the same
 * extensions from the same list.
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [],
  extensions: healthStatusPageExtensions,
});
