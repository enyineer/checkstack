import {
  createFrontendPlugin,
  createSlotExtension,
  TopBarActionsSlot,
  UserMenuItemsSlot,
} from "@checkstack/frontend-api";
import {
  notificationAccess,
  notificationRoutes,
  notificationRoutingSettingsPage,
  notificationsSettingsPage,
  pluginMetadata,
} from "@checkstack/notification-common";
import { Bell, Send } from "lucide-react";
import { NotificationPreferencesMenuItem } from "./components/NotificationPreferencesMenuItem";
import { NotificationBell } from "./components/NotificationBell";
import {
  FIRST_STEPS_CHAPTER_ID,
  tourChaptersExtension,
} from "@checkstack/tips-common";
import { useHasConnectedChannel } from "./first-steps-done";
import { notificationTourContribution } from "@checkstack/notification-common";

// Plugin-extensible kind registry — domain frontends call `registerSubjectKind`
// at module load to bind their kinds (e.g., "catalog.system") to icon + label.
export {
  registerSubjectKind,
  getSubjectKindRenderer,
} from "./components/SubjectKindRegistry";
export type { SubjectKindRenderer } from "./components/SubjectKindRegistry";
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
  registerSubscriptionSubControls,
  getSubscriptionSubControls,
  type SubscriptionSubControlsComponent,
} from "./components/SubscriptionSubControlsRegistry";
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
  extensions: [
    tourChaptersExtension({
      id: "notification.tour",
      contribution: notificationTourContribution,
      stepDone: {
        [`${FIRST_STEPS_CHAPTER_ID}/connect-channel`]: useHasConnectedChannel,
      },
    }),
    createSlotExtension(TopBarActionsSlot, {
      id: "notification.topbar.bell",
      metadata: { position: "notifications" },
      component: NotificationBell,
    }),
    // Account menu order: Profile 10, Notification preferences 20,
    // Appearance 30, Help 40, About 50, Sign out 100.
    createSlotExtension(UserMenuItemsSlot, {
      id: "notification.user-menu.preferences",
      metadata: { priority: 20 },
      component: NotificationPreferencesMenuItem,
    }),
  ],
});
