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
        return { kind: "locked", reason: `Muted through ${entry.via?.label ?? "a parent"}` };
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
      reason: `On through ${entry.via?.label ?? "a parent"}. Mute it there, or unfollow here first.`,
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
      return viaLabel ? `Following via ${viaLabel}` : "Following";
    }
    default: {
      return `Follow${what}`;
    }
  }
}
