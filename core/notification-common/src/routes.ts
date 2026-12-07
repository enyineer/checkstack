import { createRoutes, IaNodes, mergeRoutes } from "@checkstack/common";

/**
 * Route definitions for the notification plugin. The inbox lives at
 * `/notifications`; notification preferences and routing are Settings pages.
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
  createRoutes(
    "notification",
    {
      settings: {
        path: "/notifications",
        ia: {
          parent: IaNodes.settingsPersonal,
          label: "Notifications",
          order: 1,
          keywords: ["channels", "delivery", "email", "retention"],
        },
        legacy: ["/notification/settings"],
      },
      subscriptions: {
        path: "/notifications/subscriptions",
        ia: {
          parent: IaNodes.settingsPersonal,
          label: "Notification subscriptions",
          order: 2,
          keywords: ["subscribe", "follow"],
        },
        legacy: ["/notification/subscriptions"],
      },
      deliveryAttempts: {
        path: "/notification-routing/attempts",
        ia: { parentRoute: "notification.settings", label: "Delivery attempts" },
        legacy: ["/notification/delivery-attempts"],
      },
    },
    { mount: "/settings" },
  ),
);
