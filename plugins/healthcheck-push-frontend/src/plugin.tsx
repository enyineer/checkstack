import {
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import {
  AssignmentSettingsSectionSlot,
  HealthCheckApi,
} from "@checkstack/healthcheck-common";
import { PushApi, pluginMetadata } from "@checkstack/healthcheck-push-common";

const ext = extensionScope({ plugin: pluginMetadata });

/**
 * The ping URL of a push check: a section in the health check editor's
 * per-system sheet that creates, shows (once) and rotates the URL the job
 * calls, with copyable curl / cron / systemd / PowerShell snippets and the last
 * ping and next expected call.
 */
export const plugin = createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [
    ext.slot(AssignmentSettingsSectionSlot, {
      id: "editor.push-endpoints",
      reads: [PushApi.contract.listEndpoints],
      // Which kind of check this is (the section shows for a push check only).
      optionalReads: [
        HealthCheckApi.contract.getConfiguration,
        HealthCheckApi.contract.getStrategies,
      ],
      load: () =>
        import("./components/PushEndpointsSection").then((m) => ({
          default: m.PushEndpointsSection,
        })),
    }),
  ],
});
