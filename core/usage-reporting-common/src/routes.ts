import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Usage reporting routes: Settings > Platform > Usage reporting, where a
 * platform admin chooses what this instance reports and previews the payload.
 */
export const usageReportingRoutes = createRoutes(
  "usage-reporting",
  {
    settings: {
      path: "/usage-reporting",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Usage reporting",
        order: 8,
        keywords: [
          "telemetry",
          "analytics",
          "privacy",
          "opt out",
          "do not track",
          "usage data",
          "anonymous",
        ],
      },
    },
  },
  { mount: "/settings" },
);
