import {
  createRoutes,
  settingsSectionRoute,
  type PluginRoutes,
  type RouteDefinition,
} from "@checkstack/common";
import { metricstreamSettingsSection } from "./settings";

/**
 * The stream LIST: the section's own page under Settings > Organization >
 * Telemetry (`/settings/telemetry/metric-streams`), derived from the section
 * contribution so its path and legacy URLs are declared once.
 */
const sectionRoute = settingsSectionRoute(metricstreamSettingsSection);
if (sectionRoute === undefined) {
  throw new Error("metricstreamSettingsSection must declare its own route");
}
// The list page takes no params.
const home = sectionRoute as RouteDefinition<never>;
const settingsRoutes: PluginRoutes<{ home: RouteDefinition<never> }> = {
  pluginId: home.pluginId,
  routes: { home },
};

/**
 * Route definitions for the metricstream plugin. The stream LIST is a section of
 * Settings > Organization > Telemetry (contributed to the telemetry page); a
 * stream's detail page stays under `/signals/metrics/streams/:streamId`.
 */
export const metricstreamRoutes = {
  pluginId: home.pluginId,
  routes: {
    ...settingsRoutes.routes,
    ...createRoutes(
      "metricstream",
      {
        detail: {
          path: "/metrics/streams/:streamId",
          ia: { parentRoute: home, label: "Metric stream" },
          legacy: ["/metricstream/:streamId"],
        },
      },
      { mount: "/signals" },
    ).routes,
  },
};
