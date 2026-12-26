import { resolveText } from "@checkstack/common";
import React from "react";
import { Link } from "react-router";
import type { SystemTabEmptyState as SystemTabEmptyStateModel } from "@checkstack/catalog-common";
import { Button, EmptyState } from "@checkstack/ui";
import type { ReportedAction } from "./systemActions.logic";
import type { TabEmptiness } from "./systemHubTabs.logic";

/**
 * What an open hub tab without content shows, for every tab the same. The
 * call to action is the reported `SystemActionsSlot` entry the tab named
 * (`emptyState.action`): visible only when its own access gate allows it, so
 * a manager who may not create the thing sees the explanation alone.
 */
export const SystemTabEmptyState: React.FC<{
  emptyState: SystemTabEmptyStateModel;
  emptiness: TabEmptiness;
  action: ReportedAction | undefined;
  onSelectAction: (id: string) => void;
}> = ({ emptyState, emptiness, action, onSelectAction }) => {
  const state = action?.state;
  const usable = state?.visible && !state.disabledReason ? state : undefined;
  return (
    <EmptyState
      title={
        emptiness === "nothing-visible"
          ? `No ${resolveText(emptyState.things)} you can see`
          : resolveText(emptyState.title)
      }
      description={resolveText(emptyState.description)}
      data-testid="system-tab-empty-state"
      actions={
        action && usable ? (
          usable.href ? (
            <Button asChild size="sm">
              <Link to={usable.href}>{resolveText(usable.label)}</Link>
            </Button>
          ) : (
            <Button size="sm" onClick={() => onSelectAction(action.id)}>
              {resolveText(usable.label)}
            </Button>
          )
        ) : undefined
      }
    />
  );
};
