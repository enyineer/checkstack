import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the gitops plugin (Settings).
 */
export const gitopsRoutes = createRoutes(
  "gitops",
  {
    home: {
      path: "/gitops",
      ia: {
        parent: IaNodes.settingsOrganization,
        label: "GitOps",
        order: 5,
        keywords: ["git", "repository", "sync", "provenance"],
        sections: [
          { id: "providers", label: "Providers" },
          { id: "secrets", label: "Secrets" },
          { id: "status", label: "Sync status" },
        ],
      },
      // `/gitops/providers|secrets|status` were defined but never registered
      // (the page keeps its tabs in local state); kept as defensive redirects.
      legacy: [
        "/gitops",
        "/gitops/providers",
        "/gitops/secrets",
        "/gitops/status",
      ],
    },
    kinds: {
      path: "/kind-registry",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Kind registry",
        order: 5,
        keywords: ["GitOps", "kinds", "schema"],
      },
      legacy: ["/gitops/kinds"],
    },
  },
  { mount: "/settings" },
);
