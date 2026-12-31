import type * as React from "react";
import type { RowActionCommand, RowActionSet } from "@checkstack/ui";

/**
 * The actions of a catalog row. Which of them a person may use is decided by
 * the caller: pass only the ones that are allowed. Edit leads when present;
 * otherwise the first of the rest does. Deleting stays last.
 */
export function manageRowActions({
  edit,
  duplicate,
  remove,
  controls,
}: {
  edit?: RowActionCommand;
  duplicate?: RowActionCommand;
  remove?: RowActionCommand;
  /** Controls of other plugins that sit before the actions. */
  controls?: React.ReactNode;
}): RowActionSet {
  const commands = [edit, duplicate, remove].filter(
    (command): command is RowActionCommand => command !== undefined,
  );
  const [primary, ...more] = commands;
  return { primary, more, controls };
}
