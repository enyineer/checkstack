import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the logstream plugin. Stream management lives in
 * Settings > Organization (telemetry); the URL sits under `/signals/logs`.
 */
export const logstreamRoutes = createRoutes(
  "logstream",
  {
    home: {
      path: "/logs/streams",
      ia: {
        parent: IaNodes.settingsOrganization,
        label: "Log streams",
        order: 7,
        keywords: ["telemetry", "logs", "streams"],
      },
      legacy: ["/logstream"],
    },
    detail: {
      path: "/logs/streams/:streamId",
      ia: { parentRoute: "logstream.home", label: "Log stream" },
      legacy: ["/logstream/:streamId"],
    },
  },
  { mount: "/signals" },
);
