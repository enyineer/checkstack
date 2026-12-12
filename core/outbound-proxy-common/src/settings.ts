import { defineSettingsPage, settingsFieldsFromSchema } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { outboundProxySettings } from "./proxy-settings";
import { outboundProxyContract } from "./rpc-contract";

/**
 * Settings > Platform > Outbound proxy (`/settings/outbound-proxy`). One
 * definition shared by the settings UI, the command palette and
 * `command.findSettings`. Global-only: the setting is instance-wide.
 *
 * The proxy belongs to neither the update check nor usage reporting, so it has
 * its own page; both features link here.
 */
export const outboundProxySettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "outbound-proxy",
  group: "platform",
  label: "Outbound proxy",
  description:
    "The proxy for calls this instance makes to the public internet: update checks and usage reports.",
  icon: "Network",
  routes: { page: "settings" },
  keywords: ["proxy", "egress", "HTTPS_PROXY", "NO_PROXY", "update", "usage"],
  order: 9,
  sections: [
    {
      id: "proxy",
      label: "Proxy",
      description:
        "Applies to calls this instance makes to the public internet: update checks and usage reports.",
      keywords: ["proxy", "egress", "HTTPS_PROXY", "NO_PROXY"],
      gate: { procedure: outboundProxyContract.updateOutboundProxySettings },
      fields: settingsFieldsFromSchema({ schema: outboundProxySettings.schema }),
      aiTools: [
        "outbound-proxy.getOutboundProxySettings",
        "outbound-proxy.updateOutboundProxySettings",
      ],
      order: 1,
    },
  ],
});
