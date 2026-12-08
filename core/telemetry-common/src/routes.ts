import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the telemetry plugin: Settings > Organization >
 * Telemetry. Its first section is Sources (this plugin); the log, metric and
 * trace stream lists are sections contributed by the stream plugins, each on
 * its own route (`/settings/telemetry/<kind>-streams`).
 */
export const telemetryRoutes = createRoutes(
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
