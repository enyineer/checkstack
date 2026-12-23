import { createRegisteredContext } from "../utils/registered-context";
import React, { useContext } from "react";
import { Check } from "lucide-react";
import { cn, focusRing, touchTargetHeight } from "../utils";

export const MenuCloseContext = createRegisteredContext<{ onClose?: () => void }>(
  "ui.MenuCloseContext",
  {},
);

export interface DropdownMenuItemProps {
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
  icon?: React.ReactNode;
  description?: React.ReactNode;
  closeOnClick?: boolean;
  /** Not actionable; pair with `disabledReason` to say why. */
  disabled?: boolean;
  /** Why the item is disabled; shown as its tooltip. */
  disabledReason?: string;
  /** `destructive` reads in the down colour (Delete, Remove). */
  tone?: "default" | "destructive";
  /** Tighter rows (`px-2 py-1.5`) for long lists in a popover. */
  dense?: boolean;
  /** Mark the current choice with a check (a menu that picks a value). */
  selected?: boolean;
  /** Accessible name when it differs from the visible label. */
  ariaLabel?: string;
}

export const DropdownMenuItem: React.FC<DropdownMenuItemProps> = ({
  children,
  onClick,
  className,
  icon,
  description,
  closeOnClick = true,
  disabled = false,
  disabledReason,
  tone = "default",
  dense = false,
  selected,
  ariaLabel,
}) => {
  const { onClose } = useContext(MenuCloseContext);

  const handleClick = () => {
    if (disabled) return;
    if (onClick) onClick();
    if (closeOnClick && onClose) onClose();
  };

  return (
    <button
      onClick={handleClick}
      disabled={disabled}
      title={disabled ? disabledReason : undefined}
      aria-label={ariaLabel}
      className={cn(
        "flex flex-col items-start justify-center w-full focus-visible:ring-inset text-sm transition-colors rounded overflow-hidden disabled:pointer-events-none disabled:opacity-50",
        focusRing,
        touchTargetHeight,
        dense ? "px-2 py-1.5" : "px-4 py-2",
        tone === "destructive"
          ? "text-status-down-text hover:bg-hover"
          : "text-popover-foreground hover:bg-hover hover:text-foreground",
        className,
      )}
      role={selected === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={selected}
      type="button"
    >
      <div className="flex items-center w-full overflow-hidden">
        {icon && (
          <span
            className={cn(
              "mr-3 shrink-0",
              tone === "destructive" ? "" : "text-muted-foreground",
            )}
          >
            {icon}
          </span>
        )}
        <span className="flex-1 text-left truncate">{children}</span>
        {selected && <Check aria-hidden className="ml-2 size-4 shrink-0" />}
      </div>
      {description && (
        <span
          className={cn(
            "text-xs text-muted-foreground mt-1 leading-tight text-left truncate w-full",
            icon ? "pl-7" : "",
          )}
        >
          {description}
        </span>
      )}
    </button>
  );
};

export const DropdownMenuSeparator: React.FC<{ className?: string }> = ({
  className,
}) => (
  <div
    role="separator"
    className={cn("my-1 h-px bg-border col-span-full", className)}
  />
);

export const DropdownMenuLabel: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className }) => (
  <div
    className={cn(
      "px-4 py-2 text-xs font-medium text-muted-foreground col-span-full",
      className,
    )}
  >
    {children}
  </div>
);
