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
 * whose routes are derived from their settings descriptors. A team's channels
 * are set up below `/settings/team-channels`.
 */
export const notificationRoutes = mergeRoutes(
  mergeRoutes(
    createRoutes({
      plugin: pluginMetadata,
      mount: "/notifications",
      routes: {
        home: {
          path: "/",
          ia: {
            // A main page (it opens from the bell), so it keeps the app's sidebar
            // and its breadcrumb starts at Home. The settings live elsewhere.
            parent: IaNodes.home,
            label: "Notifications",
            listed: false,
            keywords: ["inbox", "unread"],
          },
          legacy: ["/notification"],
        },
      },
    }),
    // A team's channel setup pages. Their breadcrumb runs through the Teams
    // section of Teams and access (route id `auth.teams`, named by id so this
    // package needs no dependency on auth-common), so they live under
    // `/settings`, where the settings sidebar is. They are no sub-pages of
    // `/settings/access`: a notification admin may open them without it.
    createRoutes({
      plugin: pluginMetadata,
      mount: "/settings/team-channels",
      routes: {
        teamChannelNew: {
          path: "/:teamId/new",
          ia: { parentRoute: { id: "auth.teams" }, label: "New team channel" },
          legacy: ["/notifications/teams/:teamId/channels/new"],
        },
        teamChannelEdit: {
          path: "/:teamId/:channelId",
          ia: { parentRoute: { id: "auth.teams" }, label: "Edit team channel" },
          legacy: ["/notifications/teams/:teamId/channels/:channelId"],
        },
      },
    }),
  ),
  mergeRoutes(
    settingsRouteMap(notificationsSettingsPage),
    settingsRouteMap(notificationRoutingSettingsPage),
  ),
);
