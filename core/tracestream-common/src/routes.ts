import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the tracestream plugin. Stream management lives in
 * Settings > Organization (telemetry); the URL sits under `/signals/traces`.
 */
export const tracestreamRoutes = createRoutes(
  "tracestream",
  {
    home: {
      path: "/traces/streams",
      ia: {
        parent: IaNodes.settingsOrganization,
        label: "Trace streams",
        order: 9,
        keywords: ["telemetry", "traces", "streams"],
      },
      legacy: ["/tracestream"],
    },
    detail: {
      path: "/traces/streams/:streamId",
      ia: { parentRoute: "tracestream.home", label: "Trace stream" },
      legacy: ["/tracestream/:streamId"],
    },
  },
  { mount: "/signals" },
);
