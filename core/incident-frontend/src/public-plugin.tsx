import { createFrontendPlugin } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/incident-common";
import { incidentStatusPageExtensions } from "./status-page/extensions";

/**
 * The LEAN entry the public status-page bundle loads as a Module Federation
 * remote (`vite.config.ts` exposes this as `./plugin`). It contributes ONLY the
 * incident status-widget renderer and the public incident detail page: no admin
 * routes, no editors, no dashboard slots. The lean public bundle (and the
 * custom-domain one) loads no plugin up front, so this is how a published page
 * gets its incident widget and its detail pages drawn.
 *
 * The admin app bundles the FULL plugin (`index.tsx`), which carries the same
 * extensions from the same list.
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [],
  extensions: incidentStatusPageExtensions,
});
