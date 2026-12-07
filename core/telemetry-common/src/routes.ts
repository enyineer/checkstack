import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the telemetry plugin (Settings > Organization).
 */
export const telemetryRoutes = createRoutes(
  "telemetry",
  {
    sources: {
      path: "/telemetry-sources",
      ia: {
        parent: IaNodes.settingsOrganization,
        label: "Telemetry sources",
        order: 6,
        keywords: ["telemetry", "ingest", "scrape", "OTLP"],
      },
      legacy: ["/telemetry/sources"],
    },
  },
  { mount: "/settings" },
);
