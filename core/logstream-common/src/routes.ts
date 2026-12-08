import { createRoutes, IaNodes, mergeRoutes } from "@checkstack/common";

/**
 * Route definitions for the logstream plugin. The stream LIST is a section of
 * Settings > Organization > Telemetry (`/settings/telemetry/log-streams`,
 * contributed to the telemetry page); a stream's detail page stays under
 * `/signals/logs/streams/:streamId`.
 */
export const logstreamRoutes = mergeRoutes(
  createRoutes(
    "logstream",
    {
      home: {
        path: "/telemetry/log-streams",
        ia: {
          parent: IaNodes.settingsOrganization,
          label: "Log streams",
          listed: false,
          keywords: ["telemetry", "logs", "streams"],
        },
        legacy: ["/logstream", "/signals/logs/streams"],
      },
    },
    { mount: "/settings" },
  ),
  createRoutes(
    "logstream",
    {
      detail: {
        path: "/logs/streams/:streamId",
        ia: { parentRoute: "logstream.home", label: "Log stream" },
        legacy: ["/logstream/:streamId"],
      },
    },
    { mount: "/signals" },
  ),
);
