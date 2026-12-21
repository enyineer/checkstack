import * as React from "react";
import { cn } from "../utils";
import { MoreVertical } from "lucide-react";
import { Button } from "./Button";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import { DropdownMenuItem, MenuCloseContext } from "./Menu";

/**
 * RowActions - the container for a table row's action cluster. Renders its
 * actions right-aligned with consistent spacing. Pair with {@link RowAction}
 * so every data table's actions look identical.
 */
export function RowActions({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}): React.ReactElement {
  return (
    <div className={cn("flex items-center justify-end gap-1", className)}>
      {children}
    </div>
  );
}

export interface RowActionProps {
  /**
   * The action's icon component (e.g. a lucide `Trash`). Rendered at a fixed
   * size so actions never differ in size between tables.
   */
  icon: React.ComponentType<{ className?: string }>;
  /** Accessible name for the button; also the default tooltip. */
  label: string;
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  /** Tooltip override (e.g. a "Managed by GitOps" lock reason). Defaults to `label`. */
  title?: string;
  /**
   * Tints the icon while keeping the same quiet ghost-button shape - `RowAction`
   * is deliberately never a solid filled button, so a delete or a confirm reads
   * the same weight as an edit across every table. `destructive` is red (delete,
   * remove); `success` is green (resolve, complete, approve).
   */
  tone?: "default" | "destructive" | "success";
  /**
   * Optional small count/indicator shown next to the icon (e.g. a "3 assigned"
   * badge). When set the button grows from the fixed square to fit the badge;
   * omit for the normal icon-only action.
   */
  badge?: React.ReactNode;
}

/**
 * RowAction - the single, canonical style for a table row action: a subtle,
 * compact ghost icon button. `tone="destructive"` only tints it; it is never a
 * loud filled button. Use inside {@link RowActions}.
 */
export const RowAction = React.forwardRef<HTMLButtonElement, RowActionProps>(
  ({ icon: Icon, label, onClick, disabled, title, tone = "default", badge }, ref) => (
    <Button
      ref={ref}
      type="button"
      variant="ghost"
      size="sm"
      className={cn(
        // 40px touch target on a phone, the compact 28px square from sm up.
        "h-10 p-0 sm:h-7",
        badge == null ? "w-10 sm:w-7" : "w-auto min-w-10 gap-0.5 px-1.5 sm:min-w-7",
        tone === "destructive" &&
          "text-destructive hover:bg-destructive/10 hover:text-destructive/90",
        tone === "success" &&
          "text-success hover:bg-success/10 hover:text-success/90",
      )}
      disabled={disabled}
      aria-label={label}
      title={title ?? label}
      onClick={onClick}
    >
      <Icon className="h-3.5 w-3.5" />
      {badge != null && (
        <span className="flex h-4 min-w-4 items-center justify-center rounded bg-muted px-1 text-[10px] font-semibold text-muted-foreground">
          {badge}
        </span>
      )}
    </Button>
  ),
);
RowAction.displayName = "RowAction";

export interface RowActionMenuItem {
  /** The visible, spelled-out label ("Pause checks"). */
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  /** `destructive` tints the item red (Delete). */
  tone?: "default" | "destructive";
  disabled?: boolean;
}

/**
 * RowActionMenu - the "..." overflow menu for a row's secondary actions. Keep
 * at most ONE {@link RowAction} icon visible per row (the primary one) and put
 * the rest here with spelled-out labels: four unlabeled icons per row were
 * unreadable and about 20px tap targets on a phone.
 */
export function RowActionMenu({
  items,
  label = "More actions",
}: {
  items: ReadonlyArray<RowActionMenuItem>;
  /** Accessible name of the trigger. */
  label?: string;
}): React.ReactElement {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-10 w-10 p-0 sm:h-7 sm:w-7"
          aria-label={label}
          title={label}
        >
          <MoreVertical className="h-3.5 w-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-52 p-1">
        <MenuCloseContext.Provider value={{ onClose: () => setOpen(false) }}>
          {items.map((item) => (
            <DropdownMenuItem
              key={item.label}
              onClick={item.disabled ? undefined : item.onClick}
              icon={item.icon ? <item.icon className="h-4 w-4" /> : undefined}
              className={cn(
                item.tone === "destructive" && "text-destructive hover:text-destructive",
                item.disabled && "pointer-events-none opacity-50",
              )}
            >
              {item.label}
            </DropdownMenuItem>
          ))}
        </MenuCloseContext.Provider>
      </PopoverContent>
    </Popover>
  );
}
