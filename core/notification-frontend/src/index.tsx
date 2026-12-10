import {
  createFrontendPlugin,
  extensionScope,
  TopBarActionsSlot,
} from "@checkstack/frontend-api";
import {
  notificationAccess,
  notificationRoutes,
  notificationRoutingSettingsPage,
  notificationsSettingsPage,
  pluginMetadata,
} from "@checkstack/notification-common";
import { Bell, Send } from "lucide-react";
import { NotificationBell } from "./components/NotificationBell";
import {
  FIRST_STEPS_CHAPTER_ID,
} from "@checkstack/tips-common";
import { useHasConnectedChannel } from "./first-steps-done";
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
export {
  SubscriptionRow,
  type SubscriptionRowProps,
  type ResolvedInheritance,
} from "./components/SubscriptionRow";
export {
  NotificationSubscriptionsManager,
  type NotificationSubscriptionsManagerProps,
} from "./components/NotificationSubscriptionsManager";
export {
  SubscriptionSubControlsSlot,
  subscriptionSubControls,
  useSubscriptionSubControls,
  type SubscriptionSubControlsComponent,
  type SubscriptionSubControlsMetadata,
} from "./components/SubscriptionSubControls";
export {
  BulkSubscriptionStatusProvider,
  useBulkSubscriptionStatusOptional,
  type BulkSubscriptionStatusContextValue,
  type BulkSubscriptionStatusProviderProps,
} from "./components/BulkSubscriptionStatusProvider";


const loadPreferences = () =>
  import("./pages/NotificationSettingsPage").then((m) => ({
    default: m.NotificationSettingsPage,
  }));
const loadRouting = () =>
  import("./pages/NotificationRoutingPage").then((m) => ({
    default: m.NotificationRoutingPage,
  }));

export const notificationPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: notificationRoutes.routes.home,
      load: () =>
        import("./pages/NotificationsPage").then((m) => ({
          default: m.NotificationsPage,
        })),
    },
    {
      // Settings > Personal > Notifications (channels, subscriptions).
      // Per-user, so meaningless to anonymous visitors.
      route: notificationRoutes.routes.settings,
      load: loadPreferences,
      nav: {
        icon: Bell,
        isVisible: ({ isAuthenticated }) => isAuthenticated,
      },
    },
    { route: notificationRoutes.routes.settingsSection, load: loadPreferences },
    { route: notificationRoutes.routes.subscriptions, load: loadPreferences },
    {
      // Settings > Organization > Notification routing (admin only; the
      // settings shell gates each section from the descriptor).
      route: notificationRoutes.routes.routing,
      load: loadRouting,
      accessRule: notificationAccess.admin,
      nav: { icon: Send },
    },
    {
      route: notificationRoutes.routes.routingSection,
      load: loadRouting,
      accessRule: notificationAccess.admin,
    },
    {
      route: notificationRoutes.routes.deliveryAttempts,
      load: loadRouting,
      accessRule: notificationAccess.admin,
    },
  ],
  settings: {
    pages: [
      { descriptor: notificationsSettingsPage, sectionLayout: "tabs" },
      { descriptor: notificationRoutingSettingsPage, sectionLayout: "tabs" },
    ],
  },
  tour: {
    contribution: notificationTourContribution,
        stepDone: {
          [`${FIRST_STEPS_CHAPTER_ID}/connect-channel`]: useHasConnectedChannel,
        },
  },
  extensions: [
    ext.slot(TopBarActionsSlot, {
      id: "topbar.bell",
      metadata: { position: "notifications" },
      component: NotificationBell,
    }),
  ],
});
