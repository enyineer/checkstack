import { createRoutes, IaNodes, mergeRoutes } from "@checkstack/common";

/**
 * Triage routes. Home itself (`/`) belongs to the shell, which renders the
 * triage queue from `HomeViewSlot`, so triage only owns the wall-link pages:
 * the management list under Settings > Organization and the anonymous wall a
 * link opens.
 */
export const triageRoutes = mergeRoutes(
  createRoutes(
    "triage",
    {
      /** Settings > Organization > Wall links. */
      wallLinks: {
        path: "/wall-links",
        ia: {
          parent: IaNodes.settingsOrganization,
          label: "Wall links",
          order: 7,
          keywords: ["kiosk", "wall screen", "tv", "anonymous link", "share home"],
        },
      },
    },
    { mount: "/settings" },
  ),
  createRoutes("triage", {
    /**
     * The anonymous wall a link opens. The token is in the URL FRAGMENT
     * (`/triage/wall#<token>`), so it never reaches the server's access logs.
     */
    wall: {
      path: "/wall",
      ia: {
        exempt: "public",
        reason: "Wall screen opened through an anonymous wall link",
      },
    },
  }),
);
