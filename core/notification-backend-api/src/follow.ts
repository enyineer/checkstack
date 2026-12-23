import { pluginMetadata } from "@checkstack/notification-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type {
  AlertType,
  AnyNotificationTarget,
} from "@checkstack/notification-common";

/**
 * How a plugin makes things followable:
 *
 * ```ts
 * init: async () => {
 *   const follows = env.getExtensionPoint(notificationFollowExtensionPoint);
 *   follows.registerTarget(incidentTarget);      // a kind of resource you own
 *   follows.registerAlertType(incidentAlertType); // a kind of notification you send
 * },
 * ```
 *
 * Both are bound to the registering plugin: a target or alert type owned by
 * another plugin is rejected. Everything contributed is persisted once every
 * plugin is ready (targets first, so alert types can point at them), and at
 * once when contributed later by a plugin installed at runtime.
 */
export interface NotificationFollowExtensionPoint {
  registerTarget(target: AnyNotificationTarget): void;
  registerAlertType(alertType: AlertType): void;
}

/** Make a plugin's resources followable and its notifications reach their followers. */
export const notificationFollowExtensionPoint =
  createExtensionPoint<NotificationFollowExtensionPoint>({
    plugin: pluginMetadata,
    id: "follow",
    contributions: { registerTarget: { ids: "qualified", idAt: "targetTypeId" }, registerAlertType: { ids: "qualified", idAt: "alertTypeId" } },
    description: "Make a plugin's resources followable and its notifications reach their followers.",
    since: "1.0.0",
  });
