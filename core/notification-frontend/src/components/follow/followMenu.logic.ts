import type {
  FollowImportance,
  FollowSetting,
  FollowState,
} from "@checkstack/notification-common";

/**
 * Pure edits behind the Follow menu: each returns the setting to store, or
 * `null` to remove the user's own setting on the resource.
 */

const followAll: FollowSetting = {
  mode: "follow",
  alertTypeIds: null,
  minImportance: "info",
};

/** The one-click Follow: every alert type, every importance. */
export function followEverythingSetting(): FollowSetting {
  return followAll;
}

export function muteSetting(): FollowSetting {
  return { mode: "mute", alertTypeIds: null, minImportance: "info" };
}

/** One alert type's row in the menu, as `getFollowStates` reports it. */
export type AlertTypeEntry = FollowState["alertTypes"][number];

export type AlertTypeToggle =
  | { kind: "set"; setting: FollowSetting | null }
  /** The row cannot express it (e.g. muting one alert type next to a follow). */
  | { kind: "locked"; reason: string };

function covers({ setting, alertTypeId }: { setting: FollowSetting; alertTypeId: string }) {
  return setting.alertTypeIds === null || setting.alertTypeIds.includes(alertTypeId);
}

function without({
  ids,
  alertTypeId,
  applicable,
}: {
  ids: readonly string[] | null;
  alertTypeId: string;
  applicable: readonly string[];
}): string[] {
  return (ids ?? applicable).filter((id) => id !== alertTypeId);
}

function followOf({
  ids,
  applicable,
  minImportance,
}: {
  ids: string[];
  applicable: readonly string[];
  minImportance: FollowImportance;
}): FollowSetting {
  const coversAll = applicable.length > 0 && applicable.every((id) => ids.includes(id));
  return { mode: "follow", alertTypeIds: coversAll ? null : ids, minImportance };
}

/**
 * Turn one alert type on or off for a resource. The user's own setting on the
 * resource is one row (follow OR mute), so:
 *
 * - on: add it to the follow; lift it from the mute (becoming a follow when
 *   nothing else is muted); or start a follow.
 * - off: drop it from the follow; or, when it is on through a parent, mute it
 *   here. A follow of other alert types cannot also mute one: locked.
 *
 * `applicable` are the alert types the resource offers, used to expand "all"
 * into a list and to collapse a full list back to "all" (so alert types added
 * later are included).
 */
export function toggleAlertType({
  direct,
  entry,
  on,
  applicable,
}: {
  direct: FollowSetting | null;
  entry: AlertTypeEntry;
  on: boolean;
  applicable: readonly string[];
}): AlertTypeToggle {
  const { alertTypeId } = entry;
  if (on) {
    if (direct?.mode === "follow") {
      const ids = [...new Set([...(direct.alertTypeIds ?? applicable), alertTypeId])];
      return { kind: "set", setting: followOf({ ids, applicable, minImportance: direct.minImportance }) };
    }
    if (direct?.mode === "mute") {
      if (!covers({ setting: direct, alertTypeId })) {
        return { kind: "locked", reason: `Muted through ${entry.via ? followViaPhrase({ label: entry.via.label }) : "a parent"}` };
      }
      const rest = without({ ids: direct.alertTypeIds, alertTypeId, applicable });
      return rest.length === 0
        ? { kind: "set", setting: { mode: "follow", alertTypeIds: [alertTypeId], minImportance: "info" } }
        : { kind: "set", setting: { ...direct, alertTypeIds: rest } };
    }
    return {
      kind: "set",
      setting: followOf({ ids: [alertTypeId], applicable, minImportance: "info" }),
    };
  }

  if (direct?.mode === "follow" && covers({ setting: direct, alertTypeId })) {
    const rest = without({ ids: direct.alertTypeIds, alertTypeId, applicable });
    return {
      kind: "set",
      setting: rest.length === 0 ? null : { ...direct, alertTypeIds: rest },
    };
  }
  // On through a parent: mute it here.
  if (direct?.mode === "follow") {
    return {
      kind: "locked",
      reason: `On through ${entry.via ? followViaPhrase({ label: entry.via.label }) : "a parent"}. Mute it there, or unfollow here first.`,
    };
  }
  if (direct?.mode === "mute") {
    const ids = [...new Set([...(direct.alertTypeIds ?? applicable), alertTypeId])];
    return {
      kind: "set",
      setting: { ...direct, alertTypeIds: applicable.every((id) => ids.includes(id)) ? null : ids },
    };
  }
  return {
    kind: "set",
    setting: { mode: "mute", alertTypeIds: [alertTypeId], minImportance: "info" },
  };
}

export function withImportance({
  direct,
  minImportance,
}: {
  direct: FollowSetting | null;
  minImportance: FollowImportance;
}): FollowSetting {
  return { ...(direct?.mode === "follow" ? direct : followAll), minImportance };
}

/** Is this alert type on for the user, directly or through a parent? */
export function alertTypeOn({
  state,
  alertTypeId,
}: {
  state: FollowState | undefined;
  alertTypeId: string;
}): boolean {
  return state?.alertTypes.find((t) => t.alertTypeId === alertTypeId)?.state === "following";
}

/**
 * How a parent reads inside a sentence. The instance-wide follow is stored
 * under the label "Everything", which does not parse after "via" or
 * "because you follow": it reads "everything" there.
 */
export function followViaPhrase({ label }: { label: string }): string {
  return label === "Everything" ? "everything" : label;
}

/** Button text for each status. */
export function followButtonLabel({
  kind,
  viaLabel,
  alertTypeTitle,
}: {
  kind: "following" | "muted" | "inherited" | "off";
  viaLabel?: string;
  /** Set on list pages ("Follow incidents"). */
  alertTypeTitle?: string;
}): string {
  const what = alertTypeTitle ? ` ${alertTypeTitle.toLowerCase()}` : "";
  switch (kind) {
    case "following": {
      return `Following${what}`;
    }
    case "muted": {
      return "Muted";
    }
    case "inherited": {
      if (!viaLabel) return "Following";
      return viaLabel === "Everything"
        ? "Following everything"
        : `Following via ${viaLabel}`;
    }
    default: {
      return `Follow${what}`;
    }
  }
}

export type FollowMenuStatus =
  | { kind: "following" | "muted" | "off" }
  | { kind: "inherited"; via: { label: string } };

/** One plain sentence on whether alerts about this reach you, and why. */
export function followStatusLine({
  status,
  direct,
}: {
  status: FollowMenuStatus;
  direct: FollowSetting | null;
}): string {
  switch (status.kind) {
    case "following": {
      return "You follow this.";
    }
    case "inherited": {
      return direct?.mode === "mute"
        ? `You get the checked alerts because you follow ${followViaPhrase({ label: status.via.label })}.`
        : `You get these alerts because you follow ${followViaPhrase({ label: status.via.label })}.`;
    }
    case "muted": {
      return "Muted. You get no alerts about this.";
    }
    case "off": {
      return "You get no alerts about this.";
    }
  }
}

/**
 * The menu's one action. Your own setting on an item is either a follow or
 * a mute, so there is always exactly one sensible thing to offer:
 * start following, stop following, mute what reaches you through a parent,
 * or undo your mute.
 */
export function followMenuAction({
  status,
  direct,
  isEverything,
}: {
  status: FollowMenuStatus;
  direct: FollowSetting | null;
  isEverything: boolean;
}): { kind: "follow" | "unfollow" | "mute" | "unmute"; label: string; hint?: string } {
  if (direct?.mode === "follow") return { kind: "unfollow", label: "Unfollow" };
  if (direct?.mode === "mute") {
    return status.kind === "inherited"
      ? { kind: "unmute", label: "Unmute", hint: "Turns the unchecked alerts back on." }
      : { kind: "unmute", label: "Unmute" };
  }
  if (status.kind === "inherited" && !isEverything) {
    return { kind: "mute", label: "Mute", hint: "Stops every alert about this one." };
  }
  return { kind: "follow", label: "Follow" };
}
