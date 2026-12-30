import type { RegisteredNotificationStrategy } from "@checkstack/notification-backend-api";
import {
  DEFAULT_CHANNEL_FILTER,
  meetsImportance,
  type ChannelFilter,
  type FollowImportance,
  type NotificationStage,
} from "@checkstack/notification-common";

/** The channel's declared default. */
export function defaultFilterOf({
  strategy,
}: {
  strategy: Pick<RegisteredNotificationStrategy, "defaultFilter">;
}): ChannelFilter {
  return strategy.defaultFilter ?? DEFAULT_CHANNEL_FILTER;
}

/** The person's choice for a channel, else the channel's default. */
export function effectiveFilter({
  strategy,
  stored,
}: {
  strategy: Pick<RegisteredNotificationStrategy, "defaultFilter">;
  stored: ChannelFilter | undefined;
}): ChannelFilter {
  return stored ?? defaultFilterOf({ strategy });
}

/**
 * Whether a channel with `filter` receives a message. Pure.
 *
 * - An on-call alert, or a message about one, always goes out.
 * - A message that says something is over depends on the recoveries switch.
 *   The importance floor judges it by the most important message about the
 *   same thing (`earlierImportance`), because a recovery itself is `info`.
 *   When that cannot be told, it goes out.
 * - A message without a stage is not a recovery.
 */
export function passesChannelFilter({
  filter,
  onCall,
  stage,
  importance,
  earlierImportance,
}: {
  filter: ChannelFilter;
  /** An on-call alert (urgency `page`) or a message about one. */
  onCall: boolean;
  stage: NotificationStage | undefined;
  importance: FollowImportance;
  /** Only read for `over`; undefined when there is nothing to judge by. */
  earlierImportance?: FollowImportance;
}): boolean {
  if (onCall) return true;
  if (filter.send === "on-call") return false;
  const { minImportance } = filter;
  if (stage !== "over") return meetsImportance({ importance, minImportance });
  if (!filter.includeRecoveries) return false;
  if (earlierImportance === undefined) return true;
  return (
    meetsImportance({ importance, minImportance }) ||
    meetsImportance({ importance: earlierImportance, minImportance })
  );
}

/** Whether the floor of `filter` needs `earlierImportance` to judge a message. */
export function needsEarlierImportance({
  filter,
  onCall,
  stage,
  importance,
}: {
  filter: ChannelFilter;
  /** An on-call alert (urgency `page`) or a message about one. */
  onCall: boolean;
  stage: NotificationStage | undefined;
  importance: FollowImportance;
}): boolean {
  return (
    !onCall &&
    stage === "over" &&
    filter.send === "everything" &&
    filter.includeRecoveries &&
    !meetsImportance({ importance, minImportance: filter.minImportance })
  );
}
