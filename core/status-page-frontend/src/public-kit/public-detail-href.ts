import { resolveRoute } from "@checkstack/common";
import {
  statusPublicRoutes,
  type BuildDetailHref,
} from "@checkstack/status-page-common";

/**
 * Detail-page hrefs for a public page served on the ADMIN origin, i.e. under
 * `/statuspage/view/<slug>/<kind>/<id>`.
 *
 * The custom-domain bundle builds its own (the page lives at the host root
 * there, so the path has no `/statuspage/view/<slug>` prefix) and passes it in.
 * Which kinds have a page is decided by the plugins that contribute them
 * through `PublicEventDetailSlot`, not here: the link is built for any kind a
 * widget declares, and a kind nobody renders lands on the neutral not-found.
 *
 * Plain paths, consumed as `<a href>` full navigations rather than router
 * links, because the same components render inside the routerless public
 * bundle.
 */
export function buildInAppDetailHref({ slug }: { slug: string }): BuildDetailHref {
  return ({ kind, id }) =>
    resolveRoute(statusPublicRoutes.routes.event, { slug, kind, id });
}
