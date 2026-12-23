import { IaNodes, navAnchor } from "@checkstack/common";
import {
  FIRST_STEPS_CHAPTER_ID,
  defineTourChapter,
  defineTourContribution,
  defineTourStepContribution,
} from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { notificationContract } from "./rpc-contract";
import { notificationRoutes } from "./routes";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const notificationTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    key: "inbox",
    title: "Notifications",
    promise: "Choose what Checkstack tells you about and where you hear it.",
    order: 90,
    since: "1.0.0",
    covers: [notificationRoutes.routes.settings, notificationRoutes.routes.routing],
    levels: [
    {
      level: "view",
      gate: notificationContract.getNotifications,
      promise: "Hear about what matters to you.",
      steps: [
      {
        id: "bell",
        title: "Read your inbox",
        text: "The bell in the top bar holds your notifications. Mark them read or remove them when you are done.",
        anchor: navAnchor(IaNodes.settings),
      },
      {
        id: "subscribe",
        title: "Subscribe",
        text: "Under Settings, Notification settings, subscribe to systems and groups you care about, and link a channel such as email or chat.",
        anchor: navAnchor(IaNodes.settings),
        route: notificationRoutes.routes.settings,
      },
      ],
    },
    ],
  }),
  ],
  steps: [
    // Every delivery channel ships switched off, so on a fresh install nobody
    // can connect one until an admin turns one on. Admins get this step first,
    // pointing at the page where that happens (Organization > Notification
    // routing), so "Connect a notification channel" is not a dead end.
    defineTourStepContribution({
      chapter: FIRST_STEPS_CHAPTER_ID,
      order: 29,
      step: {
        id: "enable-channel",
        title: "Set up how Checkstack sends alerts (admin)",
        text: "Channels such as email or chat ship switched off. Turn one on for everyone under Settings, Notification routing, so people can connect it.",
        anchor: navAnchor(IaNodes.settings),
        route: notificationRoutes.routes.routing,
        gate: notificationContract.updateDeliveryStrategy,
      },
    }),
    defineTourStepContribution({
      chapter: FIRST_STEPS_CHAPTER_ID,
      order: 30,
      step: {
        id: "connect-channel",
        title: "Choose how you get alerts",
        text: "Link a channel such as email or chat in your notification settings so you hear about problems without watching Home.",
        anchor: navAnchor(IaNodes.settings),
        route: notificationRoutes.routes.settings,
        // Personal feature: every signed-in person can link a channel.
        gate: notificationContract.getNotifications,
      },
    }),
  ],
});
