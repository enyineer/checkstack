import type { TopBarActionsMetadata } from "@checkstack/frontend-api";

const POSITION_ORDER: Record<TopBarActionsMetadata["position"], number> = {
  notifications: 0,
  account: 1,
};

/**
 * Top bar actions left to right: the notifications group, then the account
 * group; by priority (lower first) within a group. Pure; stable.
 */
export function sortTopBarActions<
  T extends { metadata?: TopBarActionsMetadata },
>({ actions }: { actions: readonly T[] }): T[] {
  const rank = (action: T) =>
    action.metadata ? POSITION_ORDER[action.metadata.position] : 2;
  return actions.toSorted(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.metadata?.priority ?? 0) - (b.metadata?.priority ?? 0),
  );
}
