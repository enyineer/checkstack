import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button, DropdownMenuItem, EmptyHint, MenuList, Popover, PopoverTrigger, PopoverContent, cn } from "@checkstack/ui";

export interface AssignMenuItem {
  id: string;
  label: string;
}

interface AssignMenuProps {
  /** Trigger button content (an icon and/or text). */
  trigger: ReactNode;
  items: AssignMenuItem[];
  onSelect: (id: string) => void;
  disabled?: boolean;
  /** Accessible label for the trigger. */
  triggerLabel: string;
  /** Empty-state text when there are no items to choose. */
  emptyLabel?: string;
  className?: string;
}

/**
 * A compact "assign to …" picker (add a system to a group, a group to a system,
 * attach an environment, bulk-assign). Built on the Radix `Popover` so the menu
 * is PORTALED out of the table's `overflow-auto` wrapper - a plain absolute
 * popover would be clipped (and unclickable) inside a table cell.
 */
export function AssignMenu({
  trigger,
  items,
  onSelect,
  disabled,
  triggerLabel,
  emptyLabel = "Nothing to add",
  className,
}: AssignMenuProps): React.ReactElement {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled}
          aria-label={triggerLabel}
          title={triggerLabel}
          className={cn("h-6 border-dashed px-2 py-0.5 font-normal text-muted-foreground", className)}
        >
          {trigger}
          <ChevronDown aria-hidden className="size-3 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-64 w-56 overflow-y-auto p-1">
        {items.length === 0 ? (
          <EmptyHint className="px-2 py-1.5 text-xs">{emptyLabel}</EmptyHint>
        ) : (
          <MenuList ariaLabel={triggerLabel}>
            {items.map((item) => (
              <DropdownMenuItem
                key={item.id}
                dense
                onClick={() => {
                  onSelect(item.id);
                  setOpen(false);
                }}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </MenuList>
        )}
      </PopoverContent>
    </Popover>
  );
}
