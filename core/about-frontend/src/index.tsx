import {
  createFrontendPlugin,
  UserMenuItemsSlot,
} from "@checkstack/frontend-api";
import { aboutRoutes, pluginMetadata } from "@checkstack/about-common";
import { AboutMenuItem } from "./AboutMenuItem";

/** @deprecated Import `aboutRoutes` from `@checkstack/about-common`. */
export { aboutRoutes } from "@checkstack/about-common";

export const aboutPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: aboutRoutes.routes.page,
      load: () => import("./AboutPage").then((m) => ({ default: m.AboutPage })),
    },
  ],
  extensions: [
    {
      id: "about.user-menu.link",
      slot: UserMenuItemsSlot,
      // Sits below the appearance toggles, above Logout.
      metadata: { priority: 40 },
      component: AboutMenuItem,
    },
  ],
});

export default aboutPlugin;
