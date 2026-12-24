import type {
  ConfirmTeamChannelResult,
  TeamChannel,
  TeamChannelCodeResult,
  TeamChannelSchedule,
} from "@checkstack/notification-common";
import { formatStoredTime } from "../deliverySchedule.logic";
import { countLabel, requiredMessage, type StatusOrNeutral } from "@checkstack/common";

/** What a team channel row shows as its state. */
export interface TeamChannelStatus {
  kind: "unavailable" | "unverified" | "off" | "failing" | "on" | "working";
  /** The glyph: green only for a channel whose last delivery arrived. */
  status: StatusOrNeutral;
  label: string;
  hint: string;
}

/**
 * The one state a channel row shows, most pressing first: a channel whose type
 * an admin turned off receives nothing whatever else is set, an unconfirmed one
 * waits for its code, a turned-off one is quiet on purpose, and the rest works,
 * does not work, or has had nothing to deliver yet.
 */
export function teamChannelStatus(channel: TeamChannel): TeamChannelStatus {
  if (!channel.strategyAvailable) {
    return {
      kind: "unavailable",
      status: "degraded",
      label: "Not available",
      hint: `${channel.strategyDisplayName} is turned off or no longer installed. Ask an admin to turn it on.`,
    };
  }
  if (!channel.verified) {
    return {
      kind: "unverified",
      status: "degraded",
      label: "Waiting for code",
      hint: "Edit the channel to send it a code and type it in. Until then it receives nothing.",
    };
  }
  if (!channel.enabled) {
    return {
      kind: "off",
      status: "neutral",
      label: "Off",
      hint: "It receives nothing until you turn it on.",
    };
  }
  if (channel.lastError) {
    return {
      kind: "failing",
      status: "down",
      label: "Not working",
      hint: `Last delivery failed: ${channel.lastError}`,
    };
  }
  if (!channel.lastDeliveredAt) {
    return {
      kind: "on",
      status: "neutral",
      label: "On",
      hint: "Receives the team's alerts. Nothing was sent yet.",
    };
  }
  return {
    kind: "working",
    status: "up",
    label: "Working",
    hint: "Receives the team's alerts.",
  };
}

/** Message after asking for a code; `ok` when a code is on its way. */
export function codeResultMessage(result: TeamChannelCodeResult): { ok: boolean; message: string } {
  switch (result.status) {
    case "sent": {
      return { ok: true, message: "A code was sent to the channel. Type it below." };
    }
    case "rate-limited": {
      const seconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
      return { ok: false, message: `Too many codes for this team. Try again in ${seconds} s.` };
    }
    case "failed": {
      return { ok: false, message: `The code could not be delivered: ${result.error}` };
    }
  }
}

/** Message for a rejected code. */
export function confirmFailureMessage(
  result: Extract<ConfirmTeamChannelResult, { ok: false }>,
): string {
  switch (result.reason) {
    case "wrong": {
      return result.attemptsLeft === undefined
        ? "That code is not right."
        : `That code is not right. ${countLabel({ count: result.attemptsLeft, singular: "attempt" })} left.`;
    }
    case "expired": {
      return "The code expired. Send a new one.";
    }
    case "locked": {
      return "Too many wrong codes. Send a new one.";
    }
    case "not-yours":
    case "not-found": {
      return "This code does not belong to this channel. Send a new one.";
    }
  }
}

/** One line describing when a team channel receives its alerts. */
export function describeTeamSchedule(schedule: TeamChannelSchedule): string {
  const { quietHours } = schedule;
  const delivery =
    schedule.mode === "instant"
      ? "Instant"
      : schedule.mode === "hourly"
        ? "Hourly digest"
        : `Daily digest at ${formatStoredTime({ time: schedule.dailyAt })}`;
  if (!quietHours.enabled) return delivery;
  const bypass = quietHours.criticalBypass ? ", critical alerts always" : "";
  return `${delivery}, quiet ${formatStoredTime({ time: quietHours.start })} to ${formatStoredTime({ time: quietHours.end })} (${quietHours.timeZone})${bypass}`;
}

/** `3 alerts held for the next digest`, or undefined when nothing is held. */
export function describePending(count: number): string | undefined {
  if (count <= 0) return undefined;
  return `${countLabel({ count, singular: "alert" })} held for the next digest`;
}

/**
 * A destination picked from the strategy's list fills only the fields the
 * list knows (a Slack channel id), keeping what was typed (the webhook URL).
 */
export function mergePickedAddress({
  current,
  picked,
}: {
  current: Record<string, unknown>;
  picked: Record<string, unknown>;
}): Record<string, unknown> {
  return { ...current, ...picked };
}

/** The editable fields of a team channel (what the edit form binds to). */
export interface TeamChannelEditDraft {
  name: string;
  address: Record<string, unknown>;
  addressTouched: boolean;
  schedule: TeamChannelSchedule;
  enabled: boolean;
}

export function toEditDraft(channel: TeamChannel): TeamChannelEditDraft {
  return {
    name: channel.name,
    address: { ...channel.address },
    addressTouched: false,
    schedule: structuredClone(channel.schedule),
    enabled: channel.enabled,
  };
}

/** The `updateTeamChannel` input an edit sends. */
export interface TeamChannelPatch {
  id: string;
  name?: string;
  enabled?: boolean;
  address?: Record<string, unknown>;
  schedule?: TeamChannelSchedule;
}

/**
 * The update payload: only what changed, so saving a rename never re-sends a
 * code, and an untouched address is never re-verified.
 */
export function editPatch({
  channel,
  draft,
}: {
  channel: TeamChannel;
  draft: TeamChannelEditDraft;
}):
  | TeamChannelPatch
  | undefined {
  const name = draft.name.trim();
  const patch: TeamChannelPatch = { id: channel.id };
  if (name !== channel.name) patch.name = name;
  if (draft.enabled !== channel.enabled) patch.enabled = draft.enabled;
  if (draft.addressTouched) patch.address = draft.address;
  if (JSON.stringify(draft.schedule) !== JSON.stringify(channel.schedule)) {
    patch.schedule = draft.schedule;
  }
  return Object.keys(patch).length === 1 ? undefined : patch;
}

/** Why a schedule cannot be saved, or undefined when it can. */
export function scheduleProblem({ schedule }: { schedule: TeamChannelSchedule }): string | undefined {
  const { quietHours } = schedule;
  if (quietHours.enabled && quietHours.start === quietHours.end) {
    return "Quiet hours need different start and end times.";
  }
  return undefined;
}

/** Validation message for an edit draft, or undefined when it can be saved. */
export function validateEditDraft(draft: TeamChannelEditDraft): string | undefined {
  if (draft.name.trim() === "") return requiredMessage({ field: "name" });
  return scheduleProblem({ schedule: draft.schedule });
}
