import { resolveText } from "@checkstack/common";
import React, { useState } from "react";
import { useNavigate } from "react-router";
import { MoreHorizontal } from "lucide-react";
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@checkstack/ui";
import { buildActionMenu, type ReportedAction } from "./systemActions.logic";

/** Built-in items the catalog adds to the menu itself (edit, delete, ...). */
export interface BuiltInMenuItem {
  id: string;
  label: string;
  group: "manage" | "danger";
  onSelect: () => void;
}

const itemClass =
  "flex h-8 w-full items-center rounded px-2 text-left text-sm text-foreground hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:text-muted-foreground disabled:hover:bg-transparent";

/**
 * The hub header's overflow menu: `SystemActionsSlot` menu items grouped
 * respond / monitor / manage / danger, plus catalog's own items. Renders
 * nothing when there is no item for this caller.
 */
export const SystemActionsMenu: React.FC<{
  systemName: string;
  actions: readonly ReportedAction[];
  builtIn: readonly BuiltInMenuItem[];
  onSelectAction: (id: string) => void;
}> = ({ systemName, actions, builtIn, onSelectAction }) => {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const groups = buildActionMenu(actions);
  const builtInManage = builtIn.filter((item) => item.group === "manage");
  const builtInDanger = builtIn.filter((item) => item.group === "danger");
  if (groups.length === 0 && builtIn.length === 0) return null;

  const close = () => setOpen(false);
  const renderAction = (action: ReportedAction) => {
    const state = action.state;
    if (!state) return null;
    return (
      <button
        key={action.id}
        type="button"
        role="menuitem"
        className={itemClass}
        disabled={state.disabledReason !== undefined}
        title={state.disabledReason}
        onClick={() => {
          close();
          if (state.href) void navigate(state.href);
          else onSelectAction(action.id);
        }}
      >
        {resolveText(state.label)}
      </button>
    );
  };
  const renderBuiltIn = (item: BuiltInMenuItem) => (
    <button
      key={item.id}
      type="button"
      role="menuitem"
      className={item.group === "danger" ? `${itemClass} text-status-down-text` : itemClass}
      onClick={() => {
        close();
        item.onSelect();
      }}
    >
      {item.label}
    </button>
  );
  const sections: React.ReactNode[] = groups.map((group) => group.map((action) => renderAction(action)));
  if (builtInManage.length > 0) sections.push(builtInManage.map((item) => renderBuiltIn(item)));
  if (builtInDanger.length > 0) sections.push(builtInDanger.map((item) => renderBuiltIn(item)));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="icon"
          aria-label={`More actions for ${systemName}`}
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-1">
        <div role="menu" aria-label={`Actions for ${systemName}`}>
          {sections.map((section, index) => (
            <div
              // Sections are positional groups in a fixed order.
              key={`section-${index}`}
              className={index > 0 ? "mt-1 border-t border-border pt-1" : undefined}
            >
              {section}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
};
