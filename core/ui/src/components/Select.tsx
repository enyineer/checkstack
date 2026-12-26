import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { cn, type ControlSize, controlHeightFor, focusRing, touchTargetHeight } from "../utils";
import { usePerformance } from "./PerformanceProvider";
import type {
  PrimitiveBoxProps,
  PrimitiveButtonProps,
  SelectContentProps,
  SelectItemProps,
  SelectProps,
  SelectValueProps,
} from "./primitive-props";

/**
 * The look of every button that opens a list and shows the chosen value
 * (`SelectTrigger`, the searchable pickers of the generated forms): the same
 * border, opaque fill and text as `Input`. The height comes on top, from
 * `controlHeightFor`. Never copy these classes; a second copy drifts.
 */
export const selectTriggerClass =
  "flex w-full min-w-0 items-center justify-between gap-2 rounded border border-input bg-card px-2.5 py-1 text-sm text-left placeholder:text-muted-foreground data-[placeholder]:text-muted-foreground aria-[invalid=true]:border-destructive disabled:cursor-not-allowed disabled:opacity-50 [&>span]:min-w-0 [&>span]:line-clamp-1";

/** One choice from a list. `value={null}` shows the placeholder of `SelectValue`. */
function Select<TValue extends string = string>({
  value,
  onValueChange,
  ...props
}: SelectProps<TValue>): React.ReactElement {
  return (
    <SelectPrimitive.Root
      {...props}
      value={value === null ? "" : value}
      // The items know their values as plain strings; `TValue` is the list the caller renders.
      onValueChange={onValueChange && ((next) => onValueChange(next as TValue))}
    />
  );
}

const SelectGroup: React.ForwardRefExoticComponent<
  PrimitiveBoxProps & React.RefAttributes<HTMLDivElement>
> = SelectPrimitive.Group;

const SelectValue: React.ForwardRefExoticComponent<
  SelectValueProps & React.RefAttributes<HTMLSpanElement>
> = SelectPrimitive.Value;

const SelectTrigger = React.forwardRef<
  HTMLButtonElement,
  PrimitiveButtonProps & {
    /** `sm`: the dense control height. Never set an `h-*` class on a trigger. */
    controlSize?: ControlSize;
    /**
     * Shows a long value in full on several lines instead of cutting it. For
     * values that differ only at their end, or in a narrow column.
     */
    wrap?: boolean;
  }
>(({ className, children, controlSize, wrap = false, ...props }, ref) => (
  <SelectPrimitive.Trigger
    ref={ref}
    className={cn(
      focusRing, controlHeightFor({ size: controlSize }), selectTriggerClass,
      wrap && "h-auto min-h-8 [&>span]:line-clamp-none [&>span]:[overflow-wrap:anywhere]",
      className
    )}
    {...props}
  >
    {children}
    <SelectPrimitive.Icon asChild>
      <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
));
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName;

const SelectScrollUpButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollUpButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollUpButton
    ref={ref}
    className={cn(
      "flex cursor-default items-center justify-center py-1",
      className
    )}
    {...props}
  >
    <ChevronUp className="h-4 w-4" />
  </SelectPrimitive.ScrollUpButton>
));
SelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName;

const SelectScrollDownButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollDownButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollDownButton
    ref={ref}
    className={cn(
      "flex cursor-default items-center justify-center py-1",
      className
    )}
    {...props}
  >
    <ChevronDown className="h-4 w-4" />
  </SelectPrimitive.ScrollDownButton>
));
SelectScrollDownButton.displayName =
  SelectPrimitive.ScrollDownButton.displayName;

const SelectContent = React.forwardRef<
  HTMLDivElement,
  SelectContentProps
>(({ className, children, position = "popper", collisionPadding = 8, ...props }, ref) => {
  const { isLowPower } = usePerformance();
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        ref={ref}
        className={cn(
          "relative z-[100] max-h-96 min-w-[8rem] overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-float",
          !isLowPower && "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
          position === "popper" &&
            // As wide as its longest option, but never wider than a readable
            // line (or the trigger), and never past the edge of the screen.
            "max-w-[min(var(--radix-select-content-available-width),max(var(--radix-select-trigger-width),24rem))]",
          position === "popper" &&
            "data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
          className
        )}
        position={position}
        collisionPadding={collisionPadding}
        {...props}
      >
      <SelectScrollUpButton />
      <SelectPrimitive.Viewport
        className={cn(
          "p-1",
          position === "popper" &&
            "h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]"
        )}
      >
        {children}
      </SelectPrimitive.Viewport>
      <SelectScrollDownButton />
    </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
});
SelectContent.displayName = SelectPrimitive.Content.displayName;

const SelectLabel = React.forwardRef<
  HTMLDivElement,
  PrimitiveBoxProps
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Label
    ref={ref}
    className={cn("py-1.5 pl-8 pr-2 text-sm font-semibold", className)}
    {...props}
  />
));
SelectLabel.displayName = SelectPrimitive.Label.displayName;

const SelectItem = React.forwardRef<
  HTMLDivElement,
  SelectItemProps & {
    /**
     * A muted line under the option that explains it. It shows in the open
     * list only: the closed control repeats just the option's name.
     */
    description?: React.ReactNode;
  }
>(({ className, children, description, ...props }, ref) => {
  const nameId = React.useId();
  const descriptionId = React.useId();
  return (
  <SelectPrimitive.Item
    ref={ref}
    // Everything the option shows is its name, the explanation included.
    {...(description ? { "aria-labelledby": `${nameId} ${descriptionId}` } : {})}
    className={cn(
      "relative flex w-full cursor-default select-none items-center py-1.5 pl-8 pr-2 text-sm outline-none rounded focus:bg-hover focus:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
      touchTargetHeight,
      className
    )}
    {...props}
  >
    <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
      <SelectPrimitive.ItemIndicator>
        <Check className="h-4 w-4" />
      </SelectPrimitive.ItemIndicator>
    </span>

    <span className="min-w-0 break-words">
      <span id={nameId}>
        <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      </span>
      {description && (
        <>
          {" "}
          <span id={descriptionId} className="block text-xs text-muted-foreground">
            {description}
          </span>
        </>
      )}
    </span>
  </SelectPrimitive.Item>
  );
});
SelectItem.displayName = SelectPrimitive.Item.displayName;

const SelectSeparator = React.forwardRef<
  HTMLDivElement,
  PrimitiveBoxProps
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Separator
    ref={ref}
    className={cn("-mx-1 my-1 h-px bg-muted", className)}
    {...props}
  />
));
SelectSeparator.displayName = SelectPrimitive.Separator.displayName;

export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
};
