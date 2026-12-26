import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  outboundProxySettingsPage,
  pluginMetadata,
} from "@checkstack/outbound-proxy-common";

/**
 * The outbound proxy page. Global-only (no team grant): the section needs the
 * manage rule itself.
 */
export const outboundProxyPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        descriptor: outboundProxySettingsPage,
        sectionLayout: "stack",
        load: () =>
          import("./pages/OutboundProxySettingsPage").then((m) => ({
            default: m.OutboundProxySettingsPage,
          })),
      },
    ],
  },
});

export default outboundProxyPlugin;
