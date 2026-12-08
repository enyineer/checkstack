import { createRoutes, IaNodes, mergeRoutes } from "@checkstack/common";

/**
 * Route definitions for the tracestream plugin. The stream LIST is a section of
 * Settings > Organization > Telemetry (`/settings/telemetry/trace-streams`,
 * contributed to the telemetry page); a stream's detail page stays under
 * `/signals/traces/streams/:streamId`.
 */
export const tracestreamRoutes = mergeRoutes(
  createRoutes(
    "tracestream",
    {
      home: {
        path: "/telemetry/trace-streams",
        ia: {
          parent: IaNodes.settingsOrganization,
          label: "Trace streams",
          listed: false,
          keywords: ["telemetry", "traces", "streams"],
        },
        legacy: ["/tracestream", "/signals/traces/streams"],
      },
    },
    { mount: "/settings" },
  ),
  createRoutes(
    "tracestream",
    {
      detail: {
        path: "/traces/streams/:streamId",
        ia: { parentRoute: "tracestream.home", label: "Trace stream" },
        legacy: ["/tracestream/:streamId"],
      },
    },
    { mount: "/signals" },
  ),
);
