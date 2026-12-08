import { createRoutes, IaNodes, mergeRoutes } from "@checkstack/common";

/**
 * Settings > Organization routes of the telemetry plugin.
 */
const settingsRoutes = createRoutes(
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
