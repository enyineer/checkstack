import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the api-docs plugin (Settings > Platform >
 * Developer tools). The GitOps kind registry is a section of the same page
 * with its own route (`/settings/developer/kind-registry`).
 */
export const apiDocsRoutes = createRoutes(
  "api-docs",
  {
    docs: {
      path: "/developer",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Developer tools",
        order: 6,
        keywords: ["API documentation", "OpenAPI", "REST", "SDK"],
        sections: [
          { id: "api", label: "API reference" },
          { id: "kind-registry", label: "Kind registry" },
        ],
      },
      legacy: ["/api-docs"],
    },
    section: {
      path: "/developer/:section",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Developer tools",
        listed: false,
      },
    },
  },
  { mount: "/settings" },
);
