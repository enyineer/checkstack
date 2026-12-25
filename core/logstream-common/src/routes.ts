import { pluginMetadata } from "./plugin-metadata";
import {
  createRoutes,
  settingsSectionRoute,
  type PluginRoutes,
  type RouteDefinition,
} from "@checkstack/common";
import { telemetryRoutes } from "@checkstack/telemetry-common";
import { logstreamSettingsSection } from "./settings";

/**
 * The stream LIST: the section's own page under Settings > Organization >
 * Telemetry (`/settings/telemetry/log-streams`), derived from the section
 * contribution so its path and legacy URLs are declared once.
 */
const sectionRoute = settingsSectionRoute(logstreamSettingsSection);
if (sectionRoute === undefined) {
  throw new Error("logstreamSettingsSection must declare its own route");
}
// The list page takes no params.
const home = sectionRoute as RouteDefinition<never>;
const settingsRoutes: PluginRoutes<{ home: RouteDefinition<never> }> = {
  pluginId: home.pluginId,
  routes: { home },
};

/**
 * Route definitions for the logstream plugin. The stream LIST is a section of
 * Settings > Organization > Telemetry (contributed to the telemetry page); a
 * stream's detail page sits under Explore > Logs, metrics and traces
 * (`/signals/logs/streams/:streamId`).
 */
export const logstreamRoutes = {
  pluginId: home.pluginId,
  routes: {
    ...settingsRoutes.routes,
    ...createRoutes({
      plugin: pluginMetadata,
      mount: "/signals",
      routes: {
        detail: {
          path: "/logs/streams/:streamId",
          // Under Explore > Logs, metrics and traces, NOT the settings list: readers open a
          // stream from there, and a read-gated page placed
          // under Settings > Organization > Telemetry showed that settings
          // trail (breadcrumbs, palette) to people who cannot change it.
          ia: {
            parentRoute: telemetryRoutes.routes.signals,
            label: "Log stream",
          },
          legacy: ["/logstream/:streamId"],
        },
      },
    }).routes,
  },
};
