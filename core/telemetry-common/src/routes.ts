import { pluginMetadata } from "./plugin-metadata";
import {
  createRoutes,
  IaNodes,
  mergeRoutes,
  settingsRouteMap,
} from "@checkstack/common";
import { telemetrySettingsPage } from "./settings";

/**
 * Settings > Organization > Telemetry, derived from the settings page
 * descriptor: `sources` is `/settings/telemetry` (opens on the Sources
 * section), `telemetrySection` its `/settings/telemetry/:section`. The source
 * editor is a sub-route: `sourceCreate` (`/settings/telemetry/source/new`) and
 * `sourceEdit` (`/settings/telemetry/source/:sourceId`). The log,
 * metric and trace stream lists are sections contributed by the stream
 * plugins, each on its own route (`/settings/telemetry/<kind>-streams`).
 */
const settingsRoutes = settingsRouteMap(telemetrySettingsPage);

/**
 * The page "Logs, metrics and traces" (Explore). `/signals` opens the first tab;
 * `/signals/<kind>` a specific one (each tab is contributed through
 * `SignalsExplorerTabSlot`). Filters live in the query string.
 */
const explorerRoutes = createRoutes({
  plugin: pluginMetadata,
  mount: "/signals",
  routes: {
    signals: {
      path: "/",
      ia: {
        parent: IaNodes.explore,
        label: "Logs, metrics and traces",
        description: "Logs, metrics and traces your systems send, in one place.",
        icon: "Radio",
        order: 10,
        keywords: ["logs", "metrics", "traces", "signals", "explore", "search"],
      },
    },
    signalsKind: {
      path: "/:kind",
      ia: { parentRoute: "signals", label: "Logs, metrics and traces" },
    },
  },
});

/** Route definitions for the telemetry plugin. */
export const telemetryRoutes = mergeRoutes(settingsRoutes, explorerRoutes);
