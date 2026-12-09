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
    // One secret: metadata, rotation state and every place it is used. The
    // value is never shown. `:name` is the secret name (letters, digits, `_`
    // and `-`), so it is safe in a path. New page, so no legacy path.
    detail: {
      path: "/secrets/:name",
      ia: { parentRoute: "secrets.home", label: "Secret" },
    },
  },
  { mount: "/settings" },
);
