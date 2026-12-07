import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the secrets plugin (Settings > Organization).
 */
export const secretsRoutes = createRoutes(
  "secrets",
  {
    home: {
      path: "/secrets",
      ia: {
        parent: IaNodes.settingsOrganization,
        label: "Secrets",
        order: 3,
        keywords: ["credentials", "tokens", "rotate", "vault"],
      },
      legacy: ["/secrets"],
    },
  },
  { mount: "/settings" },
);
