import {
  createFrontendPlugin,
  extensionScope,
  UserMenuItemsSlot,
} from "@checkstack/frontend-api";
import { aboutSettingsPage, pluginMetadata } from "@checkstack/about-common";
import { AboutMenuItem } from "./AboutMenuItem";

const ext = extensionScope({ plugin: pluginMetadata });


export const aboutPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        // Settings > About this installation. The first tab is for everyone, signed in or
        // not; other plugins contribute their tabs by page id.
        descriptor: aboutSettingsPage,
        sectionLayout: "tabs",
        load: () => import("./AboutPage").then((m) => ({ default: m.AboutPage })),
      },
    ],
  },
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
