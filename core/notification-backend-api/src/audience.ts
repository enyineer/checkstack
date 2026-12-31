import { pluginMetadata, type SubjectStatus } from "@checkstack/notification-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type { NotificationImportance } from "./strategy";

/**
 * External-audience fan-out for `notifyFollowers`.
 *
 * Every notification source (incident, maintenance, health) funnels through
 * `notifyFollowers`, which fans a notification out to the following AUTH
 * USERS. Some audiences are NOT auth users though - e.g. anonymous status-page
 * email subscribers. Rather than have each domain plugin know about those
 * audiences, notification-backend (platform) DEFINES this extension point and an
 * owning plugin (status-page, platform) CONTRIBUTES a sink. The sink is invoked
 * ONCE per notification, in-process, on the single pod that handled the RPC - so
 * exactly one delivery happens (it is a point RPC, not a cluster broadcast).
 *
 * Dependency direction: notification-backend defines the contract; the
 * contributor imports `@checkstack/notification-backend-api`.
 * notification-backend imports no contributor and no domain plugin.
 */
export interface NotificationAudienceEvent {
  /** Notification title. */
  title: string;
  /** Notification body (markdown; already includes the update text). */
  body: string;
  importance: NotificationImportance;
  /**
   * Ids of the affected resources of the sink's own `resourceType`: the
   * notification's subjects of that type, else the resources (or their
   * parents) it is about. A group-scoped audience (e.g. a status page) expands
   * groups itself against its OWN live source at send time, so the event
   * carries only concrete ids - notification-backend never expands a domain
   * hierarchy and never names a domain resource type.
   */
  resourceIds: string[];
  /**
   * The status the notification reports for each of those resources, where its
   * subjects carry one. Lets a sink word its own message instead of passing on
   * a text that was written for signed-in readers.
   */
  resourceStatuses?: Readonly<Record<string, SubjectStatus>>;
  /** The alert type's owning plugin (incident / maintenance / healthcheck). */
  sourcePluginId: string;
  /**
   * The catalog ENVIRONMENT id an env-scoped change (a per-environment health
   * transition) originated in. OPAQUE to notification-backend. A group-scoped
   * sink (status page) uses it to drop a change that happened in an environment
   * the page does not publish. Absent for env-less sources (incident,
   * maintenance) and system-rollup health notifications.
   */
  originEnvironmentId?: string;
  /**
   * The notification's primary action URL, absolute when Checkstack knows its
   * public address. It opens the signed-in app: an audience without an account
   * needs a link of its own.
   */
  link?: string;
  /**
   * The same for every attempt to deliver this notification. A sink that keeps
   * work for later uses it to reach nobody twice.
   */
  deliveryKey: string;
}

/** What one sink reports back for the delivery log. */
export interface NotificationAudienceDeliveryResult {
  /** How many members of the audience the notification was handed to. */
  delivered: number;
}

export interface NotificationAudienceSink {
  /**
   * The sink's id within the contributing plugin; the platform qualifies it as
   * `<pluginId>.<id>`. It attributes a failure in the logs, and it is what the
   * platform's at-most-once claim is keyed on, so two sinks of the same
   * resource type never shadow each other.
   */
  id: string;
  /**
   * The qualified resource type (`<pluginId>.<kind>`) this audience is scoped
   * by, e.g. the catalog system type for a status page. The dispatcher fills
   * `event.resourceIds` with the affected ids of this type.
   */
  resourceType: string;
  /**
   * Deliver a notification to an external (non-auth-user) audience. Throw to
   * report a failure (the platform releases its claim so a retry delivers
   * again). `signal` aborts when the platform gives up on the fan-out.
   */
  deliver(args: {
    event: NotificationAudienceEvent;
    signal?: AbortSignal;
  }): Promise<NotificationAudienceDeliveryResult | void>;
}

/** What a notification is about, before it is narrowed to one sink's type. */
export interface NotificationAffected {
  subjects?: ReadonlyArray<{ kind: string; id: string; status?: SubjectStatus }>;
  about: ReadonlyArray<{
    targetTypeId: string;
    resourceKey: string;
    parents?: ReadonlyArray<{ targetTypeId: string; resourceKey: string }>;
  }>;
}

/**
 * The affected ids of one resource type: the notification's subjects of that
 * type when it names any, else the resources (or parents) it is about. Pure.
 */
export function affectedResourceIds({
  resourceType,
  affected,
}: {
  resourceType: string;
  affected: NotificationAffected;
}): string[] {
  const subjectIds = (affected.subjects ?? [])
    .filter((subject) => subject.kind === resourceType)
    .map((subject) => subject.id);
  if (subjectIds.length > 0) return [...new Set(subjectIds)];
  return [
    ...new Set(
      affected.about
        .flatMap((resource) => [resource, ...(resource.parents ?? [])])
        .filter((resource) => resource.targetTypeId === resourceType)
        .map((resource) => resource.resourceKey),
    ),
  ];
}

export interface NotificationAudienceExtensionPoint {
  register(sink: NotificationAudienceSink): void;
}

/**
 * Register an audience sink that receives the resolved audience of a
 * notification.
 */
export const notificationAudienceExtensionPoint =
  createExtensionPoint<NotificationAudienceExtensionPoint>({
    plugin: pluginMetadata,
    id: "audience",
    contributions: { register: { ids: "local" } },
    description: "Register an audience sink that receives the resolved audience of a notification.",
    since: "1.0.0",
  });
