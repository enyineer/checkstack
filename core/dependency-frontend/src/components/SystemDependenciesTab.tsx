import React from "react";
import type { SlotContext } from "@checkstack/frontend-api";
import type { SystemTabsSlot } from "@checkstack/catalog-common";
import { SystemDependenciesPanel } from "./SystemDependenciesPanel";
import { DependencyEditor } from "./DependencyEditor";

type Props = SlotContext<typeof SystemTabsSlot>;

/**
 * The system hub's Dependencies tab: managers of the system edit its edges
 * inline (the editor that used to live in the catalog's system editor
 * dialog); everyone else sees the read-only upstream / downstream list.
 */
export const SystemDependenciesTab: React.FC<Props> = ({
  system,
  canManageSystem,
}) => {
  if (canManageSystem) {
    return <DependencyEditor systemId={system.id} systemName={system.name} />;
  }
  return <SystemDependenciesPanel system={system} />;
};
