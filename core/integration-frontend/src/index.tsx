import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  pluginMetadata,
  integrationSettingsPage,
} from "@checkstack/integration-common";

const loadConnectionEditor = () =>
  import("./pages/ConnectionEditorPage").then((m) => ({
    default: m.ConnectionEditorPage,
  }));

/**
 * Integration frontend — now scoped to connection management. The
 * legacy subscription / delivery-log pages were removed when the
 * platform moved to the Automation Platform model; operators manage
 * automations in `/automation/...` instead. The landing page lists
 * providers and links each to its connection-management page.
 */
export const integrationPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        descriptor: integrationSettingsPage,
        sectionLayout: "stack",
        load: () =>
          import("./pages/IntegrationsLandingPage").then((m) => ({
            default: m.IntegrationsLandingPage,
          })),
        // One provider's connections: the same gate as the page.
        subRouteLoads: {
          "/provider/:providerId": () =>
            import("./pages/ProviderConnectionsPage").then((m) => ({
              default: m.ProviderConnectionsPage,
            })),
          // Create / edit one connection on a full page (gated on the
          // create / update procedure).
          "/provider/:providerId/new": loadConnectionEditor,
          "/provider/:providerId/:connectionId": loadConnectionEditor,
        },
      },
    ],
  },
});

export default integrationPlugin;

export {
  registerProviderConfigExtension,
  getProviderConfigExtension,
  hasProviderConfigExtension,
} from "./provider-config-registry";

export type {
  ProviderConfigProps,
  ProviderConfigExtension,
} from "./provider-config-registry";
