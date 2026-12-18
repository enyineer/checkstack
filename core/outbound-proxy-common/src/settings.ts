import { defineSettingsPage, settingsFieldsFromSchema } from "@checkstack/common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";
import { outboundProxySettings } from "./proxy-settings";
import { outboundProxyContract } from "./rpc-contract";

const gate = { procedure: outboundProxyContract.updateOutboundProxySettings };
const aiTools = [
  "outbound-proxy.getOutboundProxySettings",
  "outbound-proxy.updateOutboundProxySettings",
];

/**
 * Settings > Platform > Outbound network (`/settings/outbound-proxy`). One
 * definition shared by the settings UI, the command palette and
 * `command.findSettings`. Global-only: the setting is instance-wide.
 *
 * The page id and route stay `outbound-proxy` (persisted); the label is
 * "Outbound network". The proxy, certificates and mirrors belong to neither
 * the update check, usage reporting nor any one feature, so they have their
 * own page; every download feature uses it.
 */
export const outboundProxySettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "outbound-proxy",
  group: "platform",
  label: "Outbound network",
  description:
    "How this instance reaches the internet: proxy, trusted certificates, download mirrors and upstream fallback.",
  icon: "Network",
  routes: { page: "settings" },
  keywords: [
    "proxy",
    "egress",
    "HTTPS_PROXY",
    "NO_PROXY",
    "mirror",
    "artifactory",
    "nexus",
    "certificate",
    "CA",
    "corporate",
    "offline",
    "air-gapped",
    "download",
  ],
  order: 9,
  sections: [
    {
      id: "proxy",
      label: "Proxy",
      description:
        "Applies to every outbound download and call to the public internet: downloads, update checks and usage reports.",
      keywords: ["proxy", "egress", "HTTPS_PROXY", "NO_PROXY"],
      gate,
      fields: settingsFieldsFromSchema({
        schema: z.object({
          proxyUrl: outboundProxySettings.schema.shape.proxyUrl,
          noProxy: outboundProxySettings.schema.shape.noProxy,
        }),
      }),
      aiTools,
      order: 1,
    },
    {
      id: "certificates",
      label: "Trusted certificates",
      description:
        "Extra root certificates trusted for outbound TLS, for example a corporate TLS-intercepting proxy.",
      keywords: ["certificate", "CA", "TLS", "SSL", "root", "intercept", "NODE_EXTRA_CA_CERTS", "PEM"],
      gate,
      fields: [{ id: "trustedCertificates", label: "Trusted certificates" }],
      aiTools,
      order: 2,
    },
    {
      id: "mirrors",
      label: "Mirrors",
      description:
        "Send downloads for a URL prefix to your own mirror, such as Artifactory or Nexus.",
      keywords: ["mirror", "artifactory", "nexus", "huggingface", "github releases", "air-gapped", "offline"],
      gate,
      fields: [{ id: "mirrorRules", label: "Mirror rules" }],
      aiTools,
      order: 3,
    },
    {
      id: "fallback",
      label: "Upstream fallback",
      description:
        "Whether a download may fall back to the original URL when its mirror fails.",
      keywords: ["fallback", "upstream", "direct"],
      gate,
      fields: [{ id: "allowDirectFallback", label: "Allow direct upstream fallback" }],
      aiTools,
      order: 4,
    },
    {
      id: "test",
      label: "Test a download URL",
      description:
        "See which URLs a download would try, and probe them through the proxy and trusted certificates.",
      keywords: ["test", "probe", "HEAD", "chain", "TLS"],
      gate,
      fields: [],
      order: 5,
    },
    {
      id: "offline",
      label: "Offline bundle",
      description:
        "Export the files features download, with their checksums, to seed a mirror for an air-gapped install.",
      keywords: ["offline", "air-gapped", "manifest", "bundle", "export", "sha256"],
      gate,
      fields: [],
      order: 6,
    },
  ],
});
