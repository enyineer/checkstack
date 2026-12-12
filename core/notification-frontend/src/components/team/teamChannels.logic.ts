import type {
  ConfirmTeamChannelResult,
  TeamChannel,
  TeamChannelCodeResult,
  TeamChannelSchedule,
} from "@checkstack/notification-common";
import { countLabel } from "@checkstack/common";

/** What a team channel row shows as its state. */
export type TeamChannelStatus =
  | { kind: "unavailable"; label: string; hint: string }
  | { kind: "unverified"; label: string; hint: string }
  | { kind: "off"; label: string; hint: string }
  | { kind: "failing"; label: string; hint: string }
  | { kind: "active"; label: string; hint: string };

/**
 * The one state a channel row shows, most pressing first: a channel whose
 * strategy an admin turned off receives nothing whatever else is set, an
 * unverified one waits for its code, a turned-off one is quiet on purpose,
 * and a verified one either works or reports its last error.
 */
export function teamChannelStatus(channel: TeamChannel): TeamChannelStatus {
  if (!channel.strategyAvailable) {
    return {
      kind: "unavailable",
      label: "Unavailable",
      hint: `${channel.strategyDisplayName} is turned off or no longer installed. Ask an admin to turn it on.`,
    };
  }
  if (!channel.verified) {
    return {
      kind: "unverified",
      label: "Waiting for code",
      hint: "Send a code to the channel and type it here. Until then it receives nothing.",
    };
  }
  if (!channel.enabled) {
    return { kind: "off", label: "Off", hint: "Turned off. It receives nothing until you turn it on." };
  }
  if (channel.lastError) {
    return { kind: "failing", label: "Failing", hint: `Last delivery failed: ${channel.lastError}` };
  }
  return {
    kind: "active",
    label: "Active",
    hint: channel.lastDeliveredAt
      ? "Receives the team's alerts."
      : "Receives the team's alerts. Nothing was sent yet.",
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
        : `That code is not right. ${result.attemptsLeft} attempts left.`;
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
        : `Daily digest at ${schedule.dailyAt}`;
  if (!quietHours.enabled) return delivery;
  const bypass = quietHours.criticalBypass ? ", critical alerts always" : "";
  return `${delivery}, quiet ${quietHours.start} to ${quietHours.end} (${quietHours.timeZone})${bypass}`;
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
}

export function toEditDraft(channel: TeamChannel): TeamChannelEditDraft {
  return {
    name: channel.name,
    address: { ...channel.address },
    addressTouched: false,
    schedule: structuredClone(channel.schedule),
  };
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
  | {
      id: string;
      name?: string;
      address?: Record<string, unknown>;
      schedule?: TeamChannelSchedule;
    }
  | undefined {
  const name = draft.name.trim();
  const patch: {
    id: string;
    name?: string;
    address?: Record<string, unknown>;
    schedule?: TeamChannelSchedule;
  } = { id: channel.id };
  if (name !== channel.name) patch.name = name;
  if (draft.addressTouched) patch.address = draft.address;
  if (JSON.stringify(draft.schedule) !== JSON.stringify(channel.schedule)) {
    patch.schedule = draft.schedule;
  }
  return Object.keys(patch).length === 1 ? undefined : patch;
}

/** Validation message for an edit draft, or undefined when it can be saved. */
export function validateEditDraft(draft: TeamChannelEditDraft): string | undefined {
  if (draft.name.trim() === "") return "Give the channel a name.";
  const { quietHours } = draft.schedule;
  if (quietHours.enabled && quietHours.start === quietHours.end) {
    return "Quiet hours need different start and end times.";
  }
  return undefined;
}
