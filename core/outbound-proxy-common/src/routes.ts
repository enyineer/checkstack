import { settingsRouteMap } from "@checkstack/common";
import { outboundProxySettingsPage } from "./settings";

/**
 * Outbound proxy routes: Settings > Platform > Outbound proxy, where a platform
 * admin configures the proxy for calls to the public internet. Derived from the
 * settings page descriptor.
 */
export const outboundProxyRoutes = settingsRouteMap(outboundProxySettingsPage);
