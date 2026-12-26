import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { notificationContract } from "./rpc-contract";

/**
 * Settings > Personal > Notification settings (`/settings/notifications`): how the
 * signed-in user is reached and what about.
 */
export const notificationsSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "notifications",
  group: "personal",
  label: "Notification settings",
  description: "How you are reached (your channels) and what about (what you follow).",
  icon: "Bell",
  routes: {
    page: "settings",
    section: "settingsSection",
    legacy: ["/notification/settings"],
  },
  keywords: ["notification preferences", "alerts", "email", "slack"],
  order: 1,
  sections: [
    {
      id: "channels",
      label: "Your channels",
      description: "Connect accounts and turn delivery channels on or off.",
      keywords: ["connect", "slack dm", "telegram", "test notification"],
      gate: { signedIn: true },
      aiTools: [
        "notification.getUserDeliveryChannels",
        "notification.setUserDeliveryPreference",
        "notification.unlinkDeliveryChannel",
        "notification.sendTestNotification",
      ],
    },
    {
      id: "schedule",
      label: "Delivery schedule",
      description:
        "Quiet hours and digests: hold notifications on your external channels and get one summary instead.",
      keywords: [
        "quiet hours",
        "do not disturb",
        "digest",
        "summary",
        "night",
        "time zone",
        "hourly",
        "daily",
      ],
      gate: { signedIn: true },
      aiTools: [
        "notification.getMyDeliverySchedule",
        "notification.setMyDeliverySchedule",
      ],
      order: 1,
    },
    {
      // `CHAT_ACCOUNTS_SECTION`: links in chat messages open this section.
      id: "chat-accounts",
      label: "Linked chat accounts",
      description:
        "The Slack, Discord and Telegram accounts whose Acknowledge button acts as you.",
      keywords: ["acknowledge button", "link slack", "link discord", "link telegram"],
      gate: { signedIn: true },
      aiTools: [
        "notification.listMyChatAccounts",
        "notification.unlinkMyChatAccount",
      ],
      order: 2,
    },
    {
      id: "subscriptions",
      route: {
        key: "subscriptions",
        legacy: ["/notification/subscriptions"],
      },
      label: "Following",
      description: "Everything you follow or muted, and what you hear about each.",
      keywords: ["follow", "unfollow", "mute", "subscribe", "unsubscribe", "subscriptions"],
      gate: { signedIn: true },
      aiTools: [
        "notification.listMyFollows",
        "notification.setFollow",
        "notification.unfollow",
        "notification.listAlertTypes",
      ],
      order: 3,
    },
  ],
});

/**
 * Settings > Organization > Notification routing
 * (`/settings/notification-routing`): delivery channels for everyone,
 * retention and the delivery attempts inspector. Notification admins only.
 */
export const notificationRoutingSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "notification-routing",
  group: "organization",
  label: "Notification routing",
  description:
    "Delivery channels for everyone, how long notifications are kept, and what was sent to whom.",
  icon: "Send",
  routes: { page: "routing", section: "routingSection" },
  keywords: ["delivery", "smtp", "webhook", "notification admin"],
  order: 2,
  sections: [
    {
      id: "channels",
      label: "Delivery channels",
      description: "Turn delivery channels on for everyone and configure them.",
      keywords: ["email", "slack", "teams", "telegram", "strategy"],
      gate: { procedure: notificationContract.getDeliveryStrategies },
      aiTools: [
        "notification.getDeliveryStrategies",
        "notification.updateDeliveryStrategy",
        "notification.testDeliveryStrategy",
      ],
    },
    {
      id: "retention",
      label: "Retention",
      description: "How long notifications are kept.",
      keywords: ["cleanup", "delete old"],
      gate: { procedure: notificationContract.setRetentionSettings },
      fields: [{ id: "retentionDays", label: "Keep notifications for" }],
      aiTools: [
        "notification.getRetentionSettings",
        "notification.setRetentionSettings",
      ],
      order: 1,
    },
    {
      id: "attempts",
      route: {
        key: "deliveryAttempts",
        legacy: ["/notification/delivery-attempts"],
      },
      label: "Deliveries",
      description: "What was sent outside the app, to whom, and what did not arrive.",
      keywords: ["failed", "attempts", "debug", "not delivered"],
      gate: { procedure: notificationContract.getDeliveryAttempts },
      aiTools: ["notification.getDeliveryAttempts"],
      order: 2,
    },
  ],
  // A delivery channel is set up on its own full page (under Notification
  // routing in the breadcrumbs). `channel`, not `channels`: sections and
  // sub-routes share one namespace.
  subRoutes: [
    {
      path: "/channel/:strategyId",
      label: "Delivery channel",
      key: "channelSetup",
      gate: { procedure: notificationContract.updateDeliveryStrategy },
    },
  ],
});
