import type {
  ConfirmTeamChannelResult,
  TeamChannel,
  TeamChannelCodeResult,
} from "@checkstack/notification-common";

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
