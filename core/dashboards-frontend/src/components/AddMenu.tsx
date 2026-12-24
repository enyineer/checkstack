import React, { useState } from "react";
import {
  ChevronDown,
  LetterH,
  LayoutTemplate,
  LineChart,
  Minus,
  Plus,
} from "lucide-react";
import {
  Button,
  DropdownMenuItem,
  DropdownMenuSeparator,
  MenuList,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@checkstack/ui";

/**
 * The dashboard editor's single "Add" menu: a data panel, a ready-made
 * panel, or a layout element (section header, divider).
 */
export const AddMenu: React.FC<{
  disabled: boolean;
  onAddPanel: () => void;
  /** Omitted when no ready-made panels are installed. */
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
        >
          <Plus className="h-4 w-4" />
          Add
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-1">
        <MenuList ariaLabel="Add to the dashboard" onClose={() => setOpen(false)}>
          <DropdownMenuItem
            icon={<LineChart className="h-4 w-4" />}
            onClick={run(onAddPanel)}
          >
            Panel
            <span className="block whitespace-normal text-xs text-muted-foreground">
              A chart, number, table or logs of your choice
            </span>
          </DropdownMenuItem>
          {onAddWidget && (
            <DropdownMenuItem
              icon={<LayoutTemplate className="h-4 w-4" />}
              onClick={run(onAddWidget)}
            >
              Ready-made panel
              <span className="block whitespace-normal text-xs text-muted-foreground">
                Filled in for you, no query to set up
              </span>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            icon={<LetterH className="h-4 w-4" />}
            onClick={run(onAddSection)}
          >
            Section header
            <span className="block whitespace-normal text-xs text-muted-foreground">
              Label the row below
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem
            icon={<Minus className="h-4 w-4" />}
            onClick={run(onAddDivider)}
          >
            Divider
            <span className="block whitespace-normal text-xs text-muted-foreground">
              Separate groups of panels
            </span>
          </DropdownMenuItem>
        </MenuList>
      </PopoverContent>
    </Popover>
  );
};
