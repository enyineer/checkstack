import type { FollowState } from "@checkstack/notification-common";

/** One team's checkbox in the Follow menu's "Follow for a team" list. */
export interface TeamFollowRowState {
  checked: boolean;
  /** A mute or a follow through a parent cannot be toggled from here. */
  locked: boolean;
  hint?: string;
}

/**
 * The team's own follow on the resource is the checkbox. A mute set on the
 * team page, or coverage through something broader (a group the team
 * follows), is shown but not toggled here, so a click never silently
 * replaces a narrower setting.
 */
export function teamFollowRowState(state: FollowState | undefined): TeamFollowRowState {
  if (!state) return { checked: false, locked: false };
  if (state.direct?.mode === "mute") {
    return { checked: false, locked: true, hint: "Muted by this team" };
  }
  if (state.direct?.mode === "follow") return { checked: true, locked: false };
  const via = state.alertTypes.find((t) => t.state === "following" && t.via)?.via;
  if (via) return { checked: false, locked: false, hint: `Included, because it follows ${via.label === "Everything" ? "everything" : via.label}` };
  return { checked: false, locked: false };
}
