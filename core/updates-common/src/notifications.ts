import { resolveRoute } from "@checkstack/common";
import {
  defineAlertType,
  createCollapseKeyBuilder,
  createSubjectKindBuilder,
  defineNotificationTarget,
} from "@checkstack/notification-common";
import { pluginMetadata } from "./plugin-metadata";
import { updatesRoutes } from "./routes";

/** The one updates scope there is today: the platform's releases. */
export const UPDATES_PLATFORM_SCOPE = "platform";

/** The platform's releases as a followable notification resource. */
export interface UpdatesFollowResource {
  scope: string;
  label: string;
}

/**
 * The platform's releases as a follow target. The Updates page is the place to
 * act on a release, so its link points there.
 */
export const updatesTarget = defineNotificationTarget({
  plugin: pluginMetadata,
  id: "updates",
  resourceKind: "updates",
  keyOf: ({ scope }: UpdatesFollowResource) => scope,
  labelOf: ({ label }: UpdatesFollowResource) => label,
  linkOf: () => resolveRoute(updatesRoutes.routes.settings),
});

/**
 * "Checkstack updates": a newer Checkstack release is available. One
 * notification per new version; users can follow or mute it like any other
 * alert type.
 */
export const updatesAvailableAlertType = defineAlertType({
  plugin: pluginMetadata,
  id: "available",
  about: [updatesTarget],
  display: {
    title: "Checkstack updates",
    description: "A newer Checkstack release is available.",
    iconName: "CircleArrowUp",
  },
});

/** One thread for the platform's update notifications. */
export const updatesCollapseKey = createCollapseKeyBuilder({ plugin: pluginMetadata, id: "available" });

/** Names the release a notification is about. */
export const createUpdatesSubject = createSubjectKindBuilder({ plugin: pluginMetadata, id: "release" });
