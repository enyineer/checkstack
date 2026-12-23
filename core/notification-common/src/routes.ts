import { pluginMetadata } from "./plugin-metadata";
import {
  createRoutes,
  IaNodes,
  mergeRoutes,
  settingsRouteMap,
} from "@checkstack/common";
import {
  notificationRoutingSettingsPage,
  notificationsSettingsPage,
} from "./settings";

/**
 * Route definitions for the notification plugin. The inbox lives at
 * `/notifications`; notification preferences and routing are Settings pages
 * whose routes are derived from their settings descriptors.
 */
export const notificationRoutes = mergeRoutes(
  createRoutes({
    plugin: pluginMetadata,
    mount: "/notifications",
    routes: {
      home: {
        path: "/",
        ia: {
          parent: IaNodes.settingsPersonal,
          label: "Notifications",
          listed: false,
          keywords: ["inbox", "unread"],
        },
        legacy: ["/notification"],
      },
      // A team's channel setup pages. Their breadcrumb runs through the Teams
      // section of Teams and access (route id `auth.teams`, named by id so
      // this package needs no dependency on auth-common).
      teamChannelNew: {
        path: "/teams/:teamId/channels/new",
        ia: { parentRoute: { id: "auth.teams" }, label: "Add team channel" },
      },
      teamChannelEdit: {
        path: "/teams/:teamId/channels/:channelId",
        ia: { parentRoute: { id: "auth.teams" }, label: "Edit team channel" },
      },
    },
  }),
  mergeRoutes(
    settingsRouteMap(notificationsSettingsPage),
    settingsRouteMap(notificationRoutingSettingsPage),
  ),
);
