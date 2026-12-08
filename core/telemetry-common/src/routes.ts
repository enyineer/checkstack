import { createRoutes, IaNodes, mergeRoutes } from "@checkstack/common";

/**
 * Route definitions for the telemetry plugin: Settings > Organization >
 * Telemetry. Its first section is Sources (this plugin); the log, metric and
 * trace stream lists are sections contributed by the stream plugins, each on
 * its own route (`/settings/telemetry/<kind>-streams`).
 */
const settingsRoutes = createRoutes(
  "telemetry",
  {
    /** The Telemetry page; opens on the Sources section. */
    sources: {
      path: "/telemetry",
      ia: {
        parent: IaNodes.settingsOrganization,
        label: "Telemetry",
        order: 6,
        keywords: ["sources", "ingest", "scrape", "OTLP", "streams"],
        sections: [
          { id: "sources", label: "Sources" },
          { id: "log-streams", label: "Log streams" },
          { id: "metric-streams", label: "Metric streams" },
          { id: "trace-streams", label: "Trace streams" },
        ],
      },
      legacy: ["/telemetry/sources", "/settings/telemetry-sources"],
    },
    section: {
      path: "/telemetry/:section",
      ia: {
        parent: IaNodes.settingsOrganization,
        label: "Telemetry",
        listed: false,
      },
    },
  },
  { mount: "/settings" },
);

/**
 * The Signals explorer (Explore > Signals). `/signals` opens the first tab;
 * `/signals/<kind>` a specific one (each tab is contributed through
 * `SignalsExplorerTabSlot`). Filters live in the query string.
 */
const explorerRoutes = createRoutes(
  "telemetry",
  {
    signals: {
      path: "/",
      ia: {
        parent: IaNodes.explore,
        label: "Signals",
        order: 10,
        keywords: ["logs", "metrics", "traces", "explore", "search"],
      },
    },
    signalsKind: {
      path: "/:kind",
      ia: { parentRoute: "telemetry.signals", label: "Signals" },
    },
  },
  { mount: "/signals" },
);

/** Route definitions for the telemetry plugin. */
export const telemetryRoutes = mergeRoutes(settingsRoutes, explorerRoutes);
