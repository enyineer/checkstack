import React, { useState } from "react";
import {
  ChevronDown,
  Heading,
  LayoutTemplate,
  LineChart,
  Minus,
  Plus,
} from "lucide-react";
import {
  Button,
  DropdownMenuItem,
  DropdownMenuSeparator,
  MenuCloseContext,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@checkstack/ui";

/**
 * The dashboard editor's single "Add" menu: a data panel, a ready-made
 * widget, or a layout element (section header, divider).
 */
export const AddMenu: React.FC<{
  disabled: boolean;
  onAddPanel: () => void;
  /** Omitted when no widgets are installed. */
  onAddWidget?: () => void;
  onAddSection: () => void;
  onAddDivider: () => void;
}> = ({ disabled, onAddPanel, onAddWidget, onAddSection, onAddDivider }) => {
  const [open, setOpen] = useState(false);
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          className="gap-1.5"
          disabled={disabled}
          aria-label="Add"
        >
          <Plus className="h-4 w-4" />
          {/* Icon-only on phones so the edit toolbar fits one row. */}
          <span className="hidden sm:inline">Add</span>
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-1">
        <MenuCloseContext.Provider value={{ onClose: () => setOpen(false) }}>
          <DropdownMenuItem
            icon={<LineChart className="h-4 w-4" />}
            onClick={run(onAddPanel)}
          >
            Panel
            <span className="block text-xs text-muted-foreground">
              Chart, stat, table or logs
            </span>
          </DropdownMenuItem>
          {onAddWidget && (
            <DropdownMenuItem
              icon={<LayoutTemplate className="h-4 w-4" />}
              onClick={run(onAddWidget)}
            >
              Widget…
              <span className="block text-xs text-muted-foreground">
                Ready-made sections
              </span>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            icon={<Heading className="h-4 w-4" />}
            onClick={run(onAddSection)}
          >
            Section header
            <span className="block text-xs text-muted-foreground">
              Label the row below
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem
            icon={<Minus className="h-4 w-4" />}
            onClick={run(onAddDivider)}
          >
            Divider
            <span className="block text-xs text-muted-foreground">
              Separate groups of panels
            </span>
          </DropdownMenuItem>
        </MenuCloseContext.Provider>
      </PopoverContent>
    </Popover>
  );
};
