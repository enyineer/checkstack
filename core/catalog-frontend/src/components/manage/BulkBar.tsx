import React from "react";
import { ActionIcon, Button, Panel } from "@checkstack/ui";

/**
 * What can be done with the selected rows of a catalog list. Wraps on a phone,
 * so no action is cut off.
 */
export const BulkBar: React.FC<{
  selectedCount: number;
  onDelete: () => void;
  /** The actions before Delete. */
  children: React.ReactNode;
}> = ({ selectedCount, onDelete, children }) => (
  <Panel
    surface="inset"
    padding="sm"
    className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2"
    data-testid="bulk-bar"
  >
    <span className="text-sm font-medium">{selectedCount} selected</span>
    {children}
    <Button variant="destructive" size="sm" onClick={onDelete}>
      <ActionIcon kind="delete" className="mr-1.5 h-4 w-4" />
      Delete
    </Button>
  </Panel>
);
