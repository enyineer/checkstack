import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the theme plugin. Appearance (theme, density, reduce
 * motion) is a personal settings page, linked from the account menu.
 */
export const themeRoutes = createRoutes(
  "theme",
  {
    appearance: {
      path: "/appearance",
      ia: {
        parent: IaNodes.settingsPersonal,
        label: "Appearance",
        order: 30,
        keywords: [
          "theme",
          "dark mode",
          "light mode",
          "density",
          "compact",
          "reduce motion",
        ],
      },
    },
    appearanceSection: {
      path: "/appearance/:section",
      ia: {
        parent: IaNodes.settingsPersonal,
        label: "Appearance",
        listed: false,
      },
    },
  },
  { mount: "/settings" },
);
