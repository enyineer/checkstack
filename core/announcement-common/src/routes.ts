import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the announcement plugin (Settings > Organization).
 */
export const announcementRoutes = createRoutes(
  "announcement",
  {
    manage: {
      path: "/announcements",
      ia: {
        parent: IaNodes.settingsOrganization,
        label: "Announcements",
        order: 2,
        keywords: ["banner", "broadcast", "message"],
      },
      legacy: ["/announcement/manage"],
    },
  },
  { mount: "/settings" },
);
