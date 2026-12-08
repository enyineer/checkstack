import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { notificationContract } from "./rpc-contract";

/**
 * Settings > Personal > Notifications (`/settings/notifications`): how the
 * signed-in user is reached and what about.
 */
export const notificationsSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "notifications",
  group: "personal",
  label: "Notifications",
  description: "How you are reached (your channels) and what about (your subscriptions).",
  iconName: "Bell",
  keywords: ["notification preferences", "alerts", "email", "slack"],
  order: 1,
  sections: [
    {
      id: "channels",
      label: "Your channels",
      description: "Connect accounts and turn delivery channels on or off.",
      keywords: ["connect", "slack dm", "telegram", "test notification"],
      gate: { requiresAuth: true },
      aiTools: [
        "notification.getUserDeliveryChannels",
        "notification.setUserDeliveryPreference",
        "notification.unlinkDeliveryChannel",
        "notification.sendTestNotification",
      ],
    },
    {
      id: "subscriptions",
      label: "Subscriptions",
      description: "What you are notified about; unsubscribe here.",
      keywords: ["subscribe", "unsubscribe", "follow"],
      gate: { requiresAuth: true },
      aiTools: [
        "notification.getSubscriptions",
        "notification.subscribe",
        "notification.unsubscribe",
      ],
      order: 1,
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
    "Delivery channels for everyone, how long notifications are kept, and delivery attempts.",
  iconName: "Send",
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
      ],
    },
    {
      id: "retention",
      label: "Retention",
      description: "How long notifications are kept.",
      keywords: ["cleanup", "delete old"],
      gate: { procedure: notificationContract.setRetentionSettings },
      fields: [{ id: "retention-days", label: "Retention days" }],
      aiTools: [
        "notification.getRetentionSettings",
        "notification.setRetentionSettings",
      ],
      order: 1,
    },
    {
      id: "attempts",
      label: "Delivery attempts",
      description: "Per-channel outcomes of recent deliveries, to debug failures.",
      keywords: ["failed", "debug", "not delivered"],
      gate: { procedure: notificationContract.getDeliveryAttempts },
      aiTools: ["notification.getDeliveryAttempts"],
      order: 2,
    },
  ],
});
