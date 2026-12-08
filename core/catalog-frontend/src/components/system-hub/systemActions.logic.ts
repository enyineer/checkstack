import type {
  SystemActionMetadata,
  SystemActionState,
} from "@checkstack/catalog-common";

/** An action's metadata plus the state its hook reported (undefined = not yet). */
export interface ReportedAction {
  id: string;
  placement: SystemActionMetadata["placement"];
  priority: number;
  group?: SystemActionMetadata["group"];
  state: SystemActionState | undefined;
}

/** Group order in the overflow menu, top to bottom. */
const GROUP_ORDER: readonly NonNullable<SystemActionMetadata["group"]>[] = [
  "respond",
  "monitor",
  "manage",
  "danger",
];

function groupRank(group: SystemActionMetadata["group"]): number {
  const index = GROUP_ORDER.indexOf(group ?? "manage");
  return index === -1 ? GROUP_ORDER.length : index;
}

/**
 * The banner's one primary action: the highest-priority `primary` candidate
 * that is visible and enabled. Ties go to the first registered.
 */
export function pickPrimaryAction(
  actions: readonly ReportedAction[],
): ReportedAction | undefined {
  let best: ReportedAction | undefined;
  for (const action of actions) {
    if (action.placement !== "primary") continue;
    if (!action.state?.visible || action.state.disabledReason) continue;
    if (!best || action.priority > best.priority) best = action;
  }
  return best;
}

/**
 * Overflow menu sections: visible `menu` actions grouped (respond, monitor,
 * manage, danger), ascending priority inside a group. Disabled items stay,
 * with their reason.
 */
export function buildActionMenu(
  actions: readonly ReportedAction[],
): ReportedAction[][] {
  const visible = actions.filter(
    (action) => action.placement === "menu" && action.state?.visible,
  );
  const groups = new Map<number, ReportedAction[]>();
  for (const action of visible) {
    const rank = groupRank(action.group);
    const list = groups.get(rank) ?? [];
    list.push(action);
    groups.set(rank, list);
  }
  return [...groups.entries()]
    .toSorted(([a], [b]) => a - b)
    .map(([, list]) => list.toSorted((a, b) => a.priority - b.priority));
}
