import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the about plugin. The About page sits at the root of
 * Settings (unlisted; reached from the account menu).
 */
export const aboutRoutes = createRoutes(
  "about",
  {
    page: {
      path: "/about",
      ia: { parent: IaNodes.settings, label: "About Checkstack", listed: false },
      legacy: ["/about"],
    },
  },
  { mount: "/settings" },
);
