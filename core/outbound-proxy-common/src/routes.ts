import { settingsRouteMap } from "@checkstack/common";
import { outboundProxySettingsPage } from "./settings";

/**
 * Outbound network routes: Settings > Platform > Outbound network, where a
 * platform admin configures the proxy, trusted certificates and mirrors. Derived from the
 * settings page descriptor.
 */
export const outboundProxyRoutes = settingsRouteMap(outboundProxySettingsPage);
