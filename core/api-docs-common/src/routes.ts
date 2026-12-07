import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the api-docs plugin (Settings > Platform).
 */
export const apiDocsRoutes = createRoutes(
  "api-docs",
  {
    docs: {
      path: "/developer",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "API and developer tools",
        order: 6,
        keywords: ["API documentation", "OpenAPI", "REST", "SDK"],
      },
      legacy: ["/api-docs"],
    },
  },
  { mount: "/settings" },
);
