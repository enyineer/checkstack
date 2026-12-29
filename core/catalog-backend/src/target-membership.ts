/**
 * "Target membership changed": the catalog's single seam for telling the
 * automation platform that the systems a target selects have changed (a member
 * joined / left a group, a link to an environment was added / removed, the
 * group, environment or a system itself was deleted). `first` / `all` outcome aggregates re-evaluate on
 * it so their latches never go stale until the next member state change.
 *
 * Every catalog write path that changes `systems_groups` /
 * `systems_environments` goes through `EntityService`, which calls
 * {@link notifyTargetMembershipChanged} after the write (router, GitOps and
 * automation actions alike). The notifier itself is wired once in the
 * plugin's `afterPluginsReady` (where `emitHook` exists) and should emit the
 * automation platform's cluster-wide hook, so every pod sees the change; it
 * is a wiring pointer, not state, and until it is set the call is a no-op.
 *
 * Teams: team grants live in auth's relation tuples, which the catalog never
 * writes. auth emits `authGrantHooks.teamGrantsChanged` (auth-common) after a
 * grant write; the catalog subscribes (`index.ts`) and reports a `teams`
 * change through the same seam when the grant is on a system or group (the
 * objects the teams target reads), see {@link teamGrantChangeToMembership}.
 */
import type { Logger } from "@checkstack/common";
import type { TeamGrantsChanged } from "@checkstack/auth-common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  TARGET_MEMBERSHIP_CHANGE_IDS_MAX,
  type TargetMembershipChanged,
} from "@checkstack/automation-common";

/** What catalog reports: automation-common's `TargetMembershipChanged`. */
export interface TargetMembershipChange {
  dimension: "systems" | "groups" | "environments" | "teams";
  /**
   * The group / environment / team ids whose member systems changed, or the
   * systems that were deleted (they leave every target that selects them).
   */
  ids: string[];
}

type Notify = (change: TargetMembershipChanged) => Promise<void>;

let wired: { notify: Notify; logger: Logger } | undefined;

/** Wire the emitter (once, from `afterPluginsReady`). */
export function setTargetMembershipNotifier(
  next: { notify: Notify; logger: Logger } | undefined,
): void {
  wired = next;
}

/**
 * Report a membership change. Never fails the catalog write it follows (the
 * write is already committed); a failed emit is logged.
 */
export async function notifyTargetMembershipChanged(
  change: TargetMembershipChange,
): Promise<void> {
  if (!wired || change.ids.length === 0) return;
  const ids = [...new Set(change.ids)];
  const occurredAt = new Date().toISOString();
  try {
    for (
      let start = 0;
      start < ids.length;
      start += TARGET_MEMBERSHIP_CHANGE_IDS_MAX
    ) {
      await wired.notify({
        dimension: change.dimension,
        ids: ids.slice(start, start + TARGET_MEMBERSHIP_CHANGE_IDS_MAX),
        occurredAt,
      });
    }
  } catch (error) {
    wired.logger.warn(
      `Could not report a ${change.dimension} membership change to automations: ${String(error)}`,
    );
  }
}

/** Object types whose team grants decide a team target's systems. */
const TEAM_TARGET_OBJECT_TYPES: ReadonlySet<string> = new Set([
  catalogResourceTypes.system,
  catalogResourceTypes.group,
]);

/**
 * The `teams` membership change a team-grant change implies, or undefined
 * when it cannot move a system in or out of a team target (a grant on an
 * incident, a dashboard, ...). A change without an object type (team
 * deleted) always counts.
 */
export function teamGrantChangeToMembership(
  change: TeamGrantsChanged,
): TargetMembershipChange | undefined {
  if (
    change.objectType !== undefined &&
    !TEAM_TARGET_OBJECT_TYPES.has(change.objectType)
  ) {
    return undefined;
  }
  return { dimension: "teams", ids: [...new Set(change.teamIds)] };
}
