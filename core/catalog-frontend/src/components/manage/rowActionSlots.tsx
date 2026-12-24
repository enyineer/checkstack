import React from "react";
import { cn } from "@checkstack/ui";

/** Tooltip of an edit or delete button that is disabled because Git owns the row. */
export const MANAGED_IN_GIT_TITLE = "Managed in Git. Change it in the repository.";

/**
 * A cell of a least width for the optional icon buttons that other plugins add to a
 * row, so a row without one still leaves its space and the built-in buttons
 * (Edit, Duplicate, Delete) line up in one column across rows.
 */
export const RowActionSlotCell: React.FC<{
  /** Tailwind min-width: room for the widest filler set (an icon with a count badge is wider). Touch-sized buttons make it grow. */
  widthClass: `min-w-${string}`;
  children: React.ReactNode;
}> = ({ widthClass, children }) => (
  <div className={cn("flex shrink-0 items-center justify-end gap-1", widthClass)}>
    {children}
  </div>
);
