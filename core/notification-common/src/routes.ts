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
  createRoutes(
    "notification",
    {
      home: {
        path: "/",
        ia: {
          parent: IaNodes.settingsPersonal,
          label: "Notifications inbox",
          listed: false,
          keywords: ["inbox", "unread"],
        },
        legacy: ["/notification"],
      },
    },
    { mount: "/notifications" },
  ),
  mergeRoutes(
    settingsRouteMap(notificationsSettingsPage),
    settingsRouteMap(notificationRoutingSettingsPage),
  ),
);
