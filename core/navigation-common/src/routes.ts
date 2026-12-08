import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Navigation routes: Settings > Platform > Findability, the admin opt-in and
 * report for on-instance findability telemetry. Sections are
 * `/settings/findability/<section>`.
 */
export const navigationRoutes = createRoutes(
  "navigation",
  {
    findability: {
      path: "/findability",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Findability",
        order: 7,
        keywords: [
          "telemetry",
          "usage",
          "analytics",
          "dead ends",
          "navigation",
          "search",
        ],
        sections: [
          { id: "collection", label: "Collection" },
          { id: "report", label: "Report" },
        ],
      },
    },
    findabilitySection: {
      path: "/findability/:section",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Findability",
        listed: false,
      },
    },
  },
  { mount: "/settings" },
);
