/**
 * Versioned schema used by `ConfigService` to persist platform-wide
 * notification defaults. The shape is the runtime `NotificationPolicy`
 * itself — each field has a built-in compile-time default so an empty
 * stored value still parses to a valid policy.
 */
import { Versioned } from "@checkstack/common";
import { NotificationPolicySchema } from "@checkstack/healthcheck-common";

export { NotificationPolicySchema as notificationDefaultsConfigV1 } from "@checkstack/healthcheck-common";

export const NOTIFICATION_DEFAULTS_CONFIG_ID = "healthcheck.notification-defaults";
export const NOTIFICATION_DEFAULTS_CONFIG_VERSION = 1;

export const notificationDefaultsConfig = new Versioned({
  version: NOTIFICATION_DEFAULTS_CONFIG_VERSION,
  schema: NotificationPolicySchema,
});
