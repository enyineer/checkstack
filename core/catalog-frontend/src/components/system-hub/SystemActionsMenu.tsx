import { resolveText } from "@checkstack/common";
import React, { useState } from "react";
import { useNavigate } from "react-router";
import { MoreHorizontal } from "lucide-react";
import {
  Button,
  DropdownMenuItem,
  Popover,
  MenuList,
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
      <DropdownMenuItem
        key={action.id}
        dense
        disabled={state.disabledReason !== undefined}
        disabledReason={state.disabledReason}
        onClick={() => {
          close();
          if (state.href) void navigate(state.href);
          else onSelectAction(action.id);
        }}
      >
        {resolveText(state.label)}
      </DropdownMenuItem>
    );
  };
  const renderBuiltIn = (item: BuiltInMenuItem) => (
    <DropdownMenuItem
      key={item.id}
      dense
      tone={item.group === "danger" ? "destructive" : "default"}
      onClick={() => {
        close();
        item.onSelect();
      }}
    >
      {item.label}
    </DropdownMenuItem>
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
        <MenuList label={`Actions for ${systemName}`}>
          {sections.map((section, index) => (
            <div
              // Sections are positional groups in a fixed order.
              key={`section-${index}`}
              className={index > 0 ? "mt-1 border-t border-border pt-1" : undefined}
            >
              {section}
            </div>
          ))}
        </MenuList>
      </PopoverContent>
    </Popover>
  );
};
