import { defineConfigRegistry } from "@checkstack/common";

/**
 * The notification delivery strategies, whose config a contract carries
 * opaquely. notification-backend validates it for the AI dry run.
 */
export const notificationStrategyRegistry = defineConfigRegistry({
  id: "notification.strategies",
  label: "Delivery strategy",
});
