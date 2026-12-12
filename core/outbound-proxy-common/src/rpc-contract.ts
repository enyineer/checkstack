import { createClientDefinition } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { outboundProxySettings } from "./proxy-settings";

/**
 * The outbound proxy contract: only the settings get/update procedures, both
 * platform-admin only (`outbound-proxy.settings.manage`, never team-scoped).
 */
export const outboundProxyContract = {
  ...outboundProxySettings.procedures,
};

/**
 * Client definition for type-safe `forPlugin` usage:
 * `const client = rpcApi.forPlugin(OutboundProxyApi);`
 */
export const OutboundProxyApi = createClientDefinition(
  outboundProxyContract,
  pluginMetadata,
);
