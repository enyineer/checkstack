import type { Gate } from "@checkstack/common";
import {
  createFrontendPlugin,
  extensionScope,
  TopBarActionsSlot,
} from "@checkstack/frontend-api";
import {
  NotificationApi,
  notificationAccess,
  notificationRoutes,
  notificationRoutingSettingsPage,
  notificationsSettingsPage,
  pluginMetadata,
} from "@checkstack/notification-common";
import { NotificationBell } from "./components/NotificationBell";
import { TeamDetailSectionsSlot } from "@checkstack/auth-frontend";
import {
  FIRST_STEPS_CHAPTER_ID,
} from "@checkstack/tips-common";
import { useHasConnectedChannel, useHasEnabledDeliveryChannel } from "./first-steps-done";
import { notificationTourContribution } from "@checkstack/notification-common";

const ext = extensionScope(pluginMetadata);

// Plugin-extensible subject kinds: domain frontends contribute an extension of
// `SubjectKindSlot` to bind their kinds (e.g., "catalog.system") to icon + label.
export {
  SubjectKindSlot,
  useSubjectKindRenderer,
  type SubjectKindMetadata,
  type SubjectKindRenderer,
} from "./components/SubjectKinds";
export { NotificationSubjects } from "./components/NotificationSubjects";
export { FollowButton, type FollowButtonProps } from "./components/follow/FollowButton";
export type { FollowEnvironmentOption } from "./components/follow/followEnvironments.logic";
export { FollowStatesProvider, useFollowState } from "./components/follow/FollowStates";
export {
  FollowDetailsSlot,
  followDetails,
  useFollowDetails,
  type FollowDetailsComponent,
  type FollowDetailsMetadata,
} from "./components/follow/followDetails";


const loadPreferences = () =>
  import("./pages/NotificationSettingsPage").then((m) => ({
    default: m.NotificationSettingsPage,
  }));
const loadRouting = () =>
  import("./pages/NotificationRoutingPage").then((m) => ({
    default: m.NotificationRoutingPage,
  }));

const loadChannelSetup = () =>
  import("./pages/DeliveryChannelSetupPage").then((m) => ({
    default: m.DeliveryChannelSetupPage,
  }));

const teamChannelGate: Gate = {
  any: [{ managesAnyTeam: true }, { anyRule: [notificationAccess.admin] }],
};

const loadTeamChannelSetup = () =>
  import("./pages/team/TeamChannelSetupPage").then((m) => ({
    default: m.TeamChannelSetupPage,
  }));

export const notificationPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: notificationRoutes.routes.home,
      // The personal inbox: a signed-in feature, hidden from guests.
      gate: { signedIn: true },
      load: () =>
        import("./pages/NotificationsPage").then((m) => ({
          default: m.NotificationsPage,
        })),
    },
    // A team's channel setup pages: full pages below the team's page. Only a
    // team's managers and notification admins change its channels (the
    // procedures enforce it in the handler); the page asks
    // `getTeamChannelAccess` for the exact team.
    {
      route: notificationRoutes.routes.teamChannelNew,
      gate: teamChannelGate,
      load: loadTeamChannelSetup,
    },
    {
      route: notificationRoutes.routes.teamChannelEdit,
      gate: teamChannelGate,
      load: loadTeamChannelSetup,
    },
  ],
  settings: {
    pages: [
      {
        descriptor: notificationsSettingsPage,
        sectionLayout: "tabs",
        load: loadPreferences,
        sectionLoads: { subscriptions: loadPreferences },
      },
      {
        descriptor: notificationRoutingSettingsPage,
        sectionLayout: "tabs",
        load: loadRouting,
        sectionLoads: { attempts: loadRouting },
        subRouteLoads: { "/channel/:strategyId": loadChannelSetup },
      },
    ],
  },
  tour: {
    contribution: notificationTourContribution,
        stepDone: {
          [`${FIRST_STEPS_CHAPTER_ID}/enable-channel`]:
            useHasEnabledDeliveryChannel,
          [`${FIRST_STEPS_CHAPTER_ID}/connect-channel`]: useHasConnectedChannel,
        },
  },
  extensions: [
    ext.slot(TopBarActionsSlot, {
      id: "topbar.bell",
      metadata: { position: "notifications" },
      component: NotificationBell,
      // The bell is the unread count; its popover list degrades to an error.
      reads: [NotificationApi.contract.getUnreadCount],
      optionalReads: [NotificationApi.contract.getNotificationThreads],
    }),
    // A team's channels and follows on its page (managers and admins only).
    ext.slot(TeamDetailSectionsSlot, {
      id: "team.channels",
      load: () =>
        import("./components/team/TeamChannelsSection").then((m) => ({
          default: m.TeamChannelsSection,
        })),
      // The access verdict decides whether the section shows at all; the
      // cards inside handle their own reads (error / denied / empty).
      reads: [NotificationApi.contract.getTeamChannelAccess],
      optionalReads: [
        NotificationApi.contract.listTeamChannels,
        NotificationApi.contract.listTeamFollows,
        NotificationApi.contract.listTeamChannelStrategies,
      ],
    }),
  ],
});
