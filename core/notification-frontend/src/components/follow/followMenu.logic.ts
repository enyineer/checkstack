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
  direct,
}: {
  ids: string[];
  applicable: readonly string[];
  /** The follow being edited: its importance and environments stay. */
  direct: FollowSetting | undefined;
}): FollowSetting {
  const coversAll = applicable.length > 0 && applicable.every((id) => ids.includes(id));
  return {
    ...(direct ?? { mode: "follow", minImportance: "info" }),
    alertTypeIds: coversAll ? null : ids,
  };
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
      return { kind: "set", setting: followOf({ ids, applicable, direct }) };
    }
    if (direct?.mode === "mute") {
      if (!covers({ setting: direct, alertTypeId })) {
        return { kind: "locked", reason: "You muted this for something it belongs to. Unmute it there." };
      }
      const rest = without({ ids: direct.alertTypeIds, alertTypeId, applicable });
      return rest.length === 0
        ? { kind: "set", setting: { mode: "follow", alertTypeIds: [alertTypeId], minImportance: "info" } }
        : { kind: "set", setting: { ...direct, alertTypeIds: rest } };
    }
    return {
      kind: "set",
      setting: followOf({ ids: [alertTypeId], applicable, direct: undefined }),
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
      reason: "On because of something else you follow. Turn it off there, or unfollow here first.",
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

/** What the button and its menu are about. */
export type FollowScope =
  /** One thing: a system, an incident. */
  | { kind: "one"; label: string }
  /** Every alert of one kind, on a list page. */
  | { kind: "all"; things: string }
  /** Everything there is (Settings > Following). */
  | { kind: "everything" };

/**
 * The button says what THIS page is about ("Follow", "Following", "Muted", on
 * a list "Following incidents"), never why the alerts reach you: that is the
 * first line of the menu.
 */
export function followButtonLabel({
  kind,
  scope,
}: {
  kind: "following" | "muted" | "inherited" | "off";
  scope: FollowScope;
}): string {
  const what = scope.kind === "all" ? ` ${scope.things}` : "";
  switch (kind) {
    case "following":
    case "inherited": {
      return `Following${what}`;
    }
    case "muted": {
      return "Muted";
    }
    default: {
      return `Follow${what}`;
    }
  }
}

/** The menu's title. */
export function followMenuTitle({ scope }: { scope: FollowScope }): string {
  switch (scope.kind) {
    case "one": {
      return scope.label;
    }
    case "all": {
      return `All ${scope.things}`;
    }
    case "everything": {
      return "Everything";
    }
  }
}

export type FollowMenuStatus =
  | { kind: "following" | "muted" | "off" }
  | { kind: "inherited"; via: { label: string } };

/** One alert type's row, with the name it is shown under. */
export interface NamedAlertType extends AlertTypeEntry {
  title: string;
}

/** The label the instance-wide follow is stored under. */
const EVERYTHING_LABEL = "Everything";

/**
 * What you follow, as the end of a sentence: "Production", "everything", or
 * '"Incidents" everywhere' when the page can only alert about one kind.
 */
export function followedPhrase({
  viaLabel,
  alertTypes,
}: {
  viaLabel: string;
  alertTypes: readonly NamedAlertType[];
}): string {
  if (viaLabel !== EVERYTHING_LABEL) return viaLabel;
  const [only] = alertTypes;
  if (only && alertTypes.length === 1) return `"${only.title}" everywhere`;
  return alertTypes.every((t) => t.state === "following") ? "everything" : "them everywhere";
}

/** The first line of the menu: whether alerts reach you, and why. */
export function followStatusLine({
  status,
  direct,
  scope,
  alertTypes = [],
}: {
  status: FollowMenuStatus;
  direct: FollowSetting | null;
  scope: FollowScope;
  alertTypes?: readonly NamedAlertType[];
}): string {
  if (scope.kind === "all") {
    return status.kind === "following"
      ? `You get alerts about all ${scope.things} you can see.`
      : `You only get alerts about the ${scope.things} you follow one by one.`;
  }
  const muted = scope.kind === "one" ? "this" : "anything";
  switch (status.kind) {
    case "following": {
      return scope.kind === "one" ? "You follow this." : "You follow everything you can see.";
    }
    case "inherited": {
      const followed = followedPhrase({ viaLabel: status.via.label, alertTypes });
      const allOn = alertTypes.every((t) => t.state === "following");
      return allOn && direct?.mode !== "mute"
        ? `You follow ${followed}, so this one is included.`
        : `You get the checked alerts because you follow ${followed}.`;
    }
    case "muted": {
      return `Muted. You get no alerts about ${muted}.`;
    }
    case "off": {
      return scope.kind === "one"
        ? "You get no alerts about this."
        : "You only get alerts about what you follow one by one.";
    }
  }
}

/**
 * Why one alert type is on or muted although you did not choose it here, when
 * that is not what the first line of the menu already says.
 */
export function alertTypeReason({
  entry,
  status,
  alertTypes,
}: {
  entry: NamedAlertType;
  status: FollowMenuStatus;
  alertTypes: readonly NamedAlertType[];
}): string | undefined {
  const { via } = entry;
  if (!via || entry.state === "off") return undefined;
  if (entry.state === "muted") {
    return via.label === EVERYTHING_LABEL
      ? "Off because you muted it everywhere"
      : `Off because you muted ${via.label}`;
  }
  if (status.kind === "inherited" && status.via.label === via.label) return undefined;
  return `On because you follow ${followedPhrase({ viaLabel: via.label, alertTypes })}`;
}

/**
 * The menu's one action. Your own setting on an item is either a follow or
 * a mute, so there is always exactly one sensible thing to offer:
 * start following, stop following, mute what reaches you through a parent,
 * or undo your mute. On a list page it is only about that kind of alert.
 */
export function followMenuAction({
  status,
  direct,
  scope,
}: {
  status: FollowMenuStatus;
  direct: FollowSetting | null;
  scope: FollowScope;
}): { kind: "follow" | "unfollow" | "mute" | "unmute"; label: string; hint?: string } {
  if (scope.kind === "all") {
    return status.kind === "following"
      ? { kind: "unfollow", label: "Unfollow" }
      : { kind: "follow", label: "Follow" };
  }
  if (direct?.mode === "follow") return { kind: "unfollow", label: "Unfollow" };
  if (direct?.mode === "mute") {
    return status.kind === "inherited"
      ? { kind: "unmute", label: "Unmute", hint: "Turns the unchecked alerts back on." }
      : { kind: "unmute", label: "Unmute" };
  }
  if (status.kind === "inherited" && scope.kind === "one") {
    return { kind: "mute", label: "Mute", hint: `Turns off every alert about ${scope.label}.` };
  }
  return { kind: "follow", label: "Follow" };
}

/**
 * May the menu show settings that belong to the whole stored follow (least
 * importance, environments)? On a list page only when that follow is about
 * nothing else: changing them there must not change other alerts unseen.
 */
export function showsFollowSettings({
  scope,
  direct,
  alertTypeId,
}: {
  scope: FollowScope;
  direct: FollowSetting | null;
  alertTypeId?: string;
}): boolean {
  if (direct?.mode !== "follow") return false;
  if (scope.kind !== "all") return true;
  return direct.alertTypeIds?.length === 1 && direct.alertTypeIds[0] === alertTypeId;
}
