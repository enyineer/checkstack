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
      // Account menu order: Profile 10, Notification preferences 20,
      // Appearance 30, Help 40, About 50, Sign out 100.
      metadata: { priority: 50 },
      component: AboutMenuItem,
    },
  ],
});

export default aboutPlugin;
