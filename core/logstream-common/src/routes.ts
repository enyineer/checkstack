import {
  createRoutes,
  settingsSectionRoute,
  type PluginRoutes,
  type RouteDefinition,
} from "@checkstack/common";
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
 * stream's detail page stays under `/signals/logs/streams/:streamId`.
 */
export const logstreamRoutes = {
  pluginId: home.pluginId,
  routes: {
    ...settingsRoutes.routes,
    ...createRoutes(
      "logstream",
      {
        detail: {
          path: "/logs/streams/:streamId",
          ia: { parentRoute: home, label: "Log stream" },
          legacy: ["/logstream/:streamId"],
        },
      },
      { mount: "/signals" },
    ).routes,
  },
};
