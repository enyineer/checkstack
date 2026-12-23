import {
  createFrontendPlugin,
  extensionScope,
  UserMenuItemsSlot,
} from "@checkstack/frontend-api";
import { aboutRoutes, pluginMetadata } from "@checkstack/about-common";
import { AboutMenuItem } from "./AboutMenuItem";

const ext = extensionScope({ plugin: pluginMetadata });


export const aboutPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: aboutRoutes.routes.page,
      load: () => import("./AboutPage").then((m) => ({ default: m.AboutPage })),
      // Reachable by everyone, signed in or not (unlisted; the account menu links it).
      gate: { public: true },
    },
  ],
  extensions: [
    ext.slot(UserMenuItemsSlot, {
      id: "user-menu.link",
      // Account menu order: Settings 10, Help 40, About 50, Sign out 100.
      metadata: { order: 50 },
      component: AboutMenuItem,
    }),
  ],
});

export default aboutPlugin;
