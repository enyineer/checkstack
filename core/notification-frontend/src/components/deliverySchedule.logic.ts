import { CHAT_LINK_CLICKER_PARAM } from "@checkstack/notification-common";
import type {
  ChannelSchedule,
  DeliveryMode,
  DeliverySchedule,
  QuietHours,
} from "@checkstack/notification-common";

/** Time zones offered in the picker when the runtime cannot list them all. */
const FALLBACK_TIME_ZONES = [
  "UTC",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

/** The browser's IANA zone, `UTC` when it cannot be determined. */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * Every IANA zone the runtime knows, with the user's current zone guaranteed
 * to be present (so an existing selection is never an unlisted option).
 */
export function listTimeZones({ include }: { include?: string }): string[] {
  let zones: string[];
  try {
    zones = Intl.supportedValuesOf("timeZone");
  } catch {
    zones = FALLBACK_TIME_ZONES;
  }
  const set = new Set(zones);
  set.add("UTC");
  if (include) set.add(include);
  return [...set].toSorted((a, b) => a.localeCompare(b));
}

export const MODE_LABEL: Record<DeliveryMode, string> = {
  instant: "Instantly",
  hourly: "Hourly digest",
  daily: "Daily digest",
};

/** The editable draft of the whole schedule (what the form binds to). */
export interface ScheduleDraft {
  quietHours: QuietHours;
  channels: Record<string, ChannelSchedule>;
}

export function toDraft({
  schedule,
}: {
  schedule: DeliverySchedule;
}): ScheduleDraft {
  return {
    quietHours: { ...schedule.quietHours },
    channels: Object.fromEntries(
      schedule.channels.map((channel) => [
        channel.strategyId,
        {
          strategyId: channel.strategyId,
          mode: channel.mode,
          dailyAt: channel.dailyAt,
          respectQuietHours: channel.respectQuietHours,
        },
      ]),
    ),
  };
}

/** Validation message for the draft, or undefined when it can be saved. */
export function validateDraft({
  draft,
}: {
  draft: ScheduleDraft;
}): string | undefined {
  const { quietHours } = draft;
  if (quietHours.enabled && quietHours.start === quietHours.end) {
    return "Quiet hours need different start and end times.";
  }
  return undefined;
}

/**
 * The save payload: only what differs from the saved schedule, so an untouched
 * channel is not rewritten (and the per-save "release what is held" side effect
 * is only triggered by a real change).
 */
export function diffDraft({
  saved,
  draft,
}: {
  saved: DeliverySchedule;
  draft: ScheduleDraft;
}):
  | {
      quietHours?: QuietHours;
      channels?: ChannelSchedule[];
    }
  | undefined {
  const quietChanged =
    JSON.stringify(saved.quietHours) !== JSON.stringify(draft.quietHours);
  const channels = saved.channels
    .map((channel) => draft.channels[channel.strategyId])
    .filter((next): next is ChannelSchedule => {
      if (!next) return false;
      const current = saved.channels.find(
        (c) => c.strategyId === next.strategyId,
      );
      return (
        current !== undefined &&
        (current.mode !== next.mode ||
          current.dailyAt !== next.dailyAt ||
          current.respectQuietHours !== next.respectQuietHours)
      );
    });
  if (!quietChanged && channels.length === 0) return undefined;
  return {
    ...(quietChanged ? { quietHours: draft.quietHours } : {}),
    ...(channels.length > 0 ? { channels } : {}),
  };
}

/** `22:00 to 07:00 (Europe/Berlin)`, with `next day` made explicit. */
export function describeQuietWindow({
  quietHours,
}: {
  quietHours: QuietHours;
}): string {
  if (!quietHours.enabled) return "Quiet hours are off.";
  const spansMidnight = quietHours.end < quietHours.start;
  return `${quietHours.start} to ${quietHours.end}${spansMidnight ? " the next day" : ""} (${quietHours.timeZone})`;
}

/** One sentence explaining what a channel mode does, shown under the select. */
export function describeChannelMode({
  channel,
}: {
  channel: ChannelSchedule;
}): string {
  switch (channel.mode) {
    case "instant": {
      return channel.respectQuietHours
        ? "Delivered right away, except during quiet hours."
        : "Delivered right away, even during quiet hours.";
    }
    case "hourly": {
      return "Collected and sent as one summary at the start of each hour.";
    }
    case "daily": {
      return `Collected and sent as one summary every day at ${channel.dailyAt}.`;
    }
  }
}

/** The query-string value `?linkChannel=<id>` of the confirm-link flow. */
export const LINK_CHANNEL_PARAM = "linkChannel";

export function readLinkRequestId({
  search,
}: {
  search: string;
}): string | undefined {
  const value = new URLSearchParams(search).get(LINK_CHANNEL_PARAM);
  return value && /^[\da-f-]{36}$/i.test(value) ? value : undefined;
}

/**
 * `?linkClicker=<strategyId>:<externalUserId>`: the chat account a TEAM
 * channel button's link code is bound to (the backend's
 * `LINK_CLICKER_QUERY_PARAM`). Absent for a personal button.
 */
export const LINK_CLICKER_PARAM = CHAT_LINK_CLICKER_PARAM;

export function readLinkClicker({ search }: { search: string }): string | undefined {
  const value = new URLSearchParams(search).get(LINK_CLICKER_PARAM);
  return value && value.length <= 300 && value.includes(":") ? value : undefined;
}
