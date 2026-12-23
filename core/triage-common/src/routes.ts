import { pluginMetadata } from "./plugin-metadata";
import { createRoutes, mergeRoutes, settingsRouteMap } from "@checkstack/common";
import { wallLinksSettingsPage } from "./settings";

/**
 * Triage routes. Home itself (`/`) belongs to the shell; triage contributes its
 * queue as a `HomeSectionSlot` section, so triage only owns the wall-link pages:
 * the management list under Settings > Organization (`wallLinks`, derived from
 * its settings page descriptor) and the anonymous wall a link opens.
 */
export const triageRoutes = mergeRoutes(
  settingsRouteMap(wallLinksSettingsPage),
  createRoutes({
    plugin: pluginMetadata,
    routes: {
      /**
       * The anonymous wall a link opens. The token is in the URL FRAGMENT
       * (`/triage/wall#<token>`), so it never reaches the server's access logs.
       */
      wall: {
        path: "/wall",
        ia: {
          exempt: "public",
          reason: "Wall screen opened through an anonymous wall link",
        },
      },
    },
  }),
);
