import { pluginMetadata } from "@checkstack/notification-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type { NotificationStrategy } from "./strategy";

export interface NotificationStrategyExtensionPoint {
  /**
   * Register a notification strategy.
   * The strategy will be namespaced by the plugin's ID automatically.
   */
  register<
    TConfig,
    TUserConfig,
    TLayoutConfig,
    TTeamAddress = undefined,
    TPersonalAddress = unknown,
  >(
    strategy: NotificationStrategy<
      TConfig,
      TUserConfig,
      TLayoutConfig,
      TTeamAddress,
      TPersonalAddress
    >,
  ): void;
}

/**
 * Register a notification delivery strategy (email, chat, push, ...).
 */
export const notificationStrategyExtensionPoint =
  createExtensionPoint<NotificationStrategyExtensionPoint>({
    plugin: pluginMetadata,
    id: "strategy",
    contributions: { register: { ids: "local", boundedConfigs: ["config", "userConfig"] } },
    description: "Register a notification delivery strategy (email, chat, push, ...).",
    since: "1.0.0",
  });
