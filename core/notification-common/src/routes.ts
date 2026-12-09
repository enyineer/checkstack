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
      /** Settings > Personal > Notifications (channels, subscriptions). */
      settings: {
        path: "/notifications",
        ia: {
          parent: IaNodes.settingsPersonal,
          label: "Notifications",
          order: 1,
          keywords: ["channels", "delivery", "email", "subscriptions", "quiet hours", "digest"],
          sections: [
            { id: "channels", label: "Your channels" },
            { id: "schedule", label: "Delivery schedule" },
            { id: "chat-accounts", label: "Linked chat accounts" },
            { id: "subscriptions", label: "Subscriptions" },
          ],
        },
        legacy: ["/notification/settings"],
      },
      settingsSection: {
        path: "/notifications/:section",
        ia: {
          parent: IaNodes.settingsPersonal,
          label: "Notifications",
          listed: false,
        },
      },
      subscriptions: {
        path: "/notifications/subscriptions",
        ia: {
          parent: IaNodes.settingsPersonal,
          label: "Notification subscriptions",
          listed: false,
          keywords: ["subscribe", "follow"],
        },
        legacy: ["/notification/subscriptions"],
      },
      /**
       * Settings > Organization > Notification routing (delivery channels,
       * retention, delivery attempts).
       */
      routing: {
        path: "/notification-routing",
        ia: {
          parent: IaNodes.settingsOrganization,
          label: "Notification routing",
          order: 2,
          keywords: ["delivery channels", "retention", "smtp", "slack"],
          sections: [
            { id: "channels", label: "Delivery channels" },
            { id: "retention", label: "Retention" },
            { id: "attempts", label: "Delivery attempts" },
          ],
        },
      },
      routingSection: {
        path: "/notification-routing/:section",
        ia: {
          parent: IaNodes.settingsOrganization,
          label: "Notification routing",
          listed: false,
        },
      },
      deliveryAttempts: {
        path: "/notification-routing/attempts",
        ia: {
          parentRoute: "notification.routing",
          label: "Delivery attempts",
        },
        legacy: ["/notification/delivery-attempts"],
      },
    },
    { mount: "/settings" },
  ),
);
