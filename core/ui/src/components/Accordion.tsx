import * as React from "react";
import * as AccordionPrimitive from "@radix-ui/react-accordion";
import { ChevronDown } from "lucide-react";
import { cn, focusRing, touchTargetHeight } from "../utils";
import { usePerformance } from "./PerformanceProvider";
import type {
  AccordionContentProps,
  AccordionItemProps,
  AccordionProps,
  PrimitiveButtonProps,
} from "./primitive-props";

/**
 * Sections that open and close. `mode` says how many are open at a time; the
 * library behind it calls "nothing open" `""`, this kit calls it `null`.
 */
function Accordion<TValue extends string = string>(
  props: AccordionProps<TValue> & React.RefAttributes<HTMLDivElement>,
): React.ReactElement {
  if (props.mode === "multiple") {
    const { mode: _mode, onValueChange, ...rest } = props;
    return (
      <AccordionPrimitive.Root
        type="multiple"
        onValueChange={onValueChange && ((value) => onValueChange(value as TValue[]))}
        {...rest}
      />
    );
  }
  const { mode, value, onValueChange, ...rest } = props;
  const emit = (next: string) => {
    if (next !== "") (props.onValueChange as ((value: TValue) => void) | undefined)?.(next as TValue);
    else if (props.mode === "optional") props.onValueChange?.(null);
  };
  return (
    <AccordionPrimitive.Root
      type="single"
      collapsible={mode === "optional"}
      value={value === null ? "" : value}
      onValueChange={onValueChange && emit}
      {...rest}
    />
  );
}

const AccordionItem = React.forwardRef<
  HTMLDivElement,
  AccordionItemProps
>(({ className, ...props }, ref) => (
  <AccordionPrimitive.Item
    ref={ref}
    className={cn("border-b border-border", className)}
    {...props}
  />
));
AccordionItem.displayName = "AccordionItem";

const AccordionTrigger = React.forwardRef<
  HTMLButtonElement,
  PrimitiveButtonProps
>(({ className, children, ...props }, ref) => (
  <AccordionPrimitive.Header className="flex">
    <AccordionPrimitive.Trigger
      ref={ref}
      className={cn(
        "flex flex-1 items-center justify-between rounded py-3 font-medium transition-colors hover:text-foreground [&[data-state=open]>svg]:rotate-180",
        focusRing,
        touchTargetHeight,
        className
      )}
      {...props}
    >
      {children}
      <ChevronDown className="h-4 w-4 shrink-0 transition-transform duration-200" />
    </AccordionPrimitive.Trigger>
  </AccordionPrimitive.Header>
));
AccordionTrigger.displayName = AccordionPrimitive.Trigger.displayName;

const AccordionContent = React.forwardRef<
  HTMLDivElement,
  AccordionContentProps
>(({ className, children, ...props }, ref) => {
  const { isLowPower } = usePerformance();
  return (
    <AccordionPrimitive.Content
      ref={ref}
      className={cn(
        "overflow-hidden text-sm transition-all",
        !isLowPower &&
          "data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down",
      )}
      {...props}
    >
      <div className={cn("pb-4 pt-0", className)}>{children}</div>
    </AccordionPrimitive.Content>
  );
});

AccordionContent.displayName = AccordionPrimitive.Content.displayName;

export { Accordion, AccordionItem, AccordionTrigger, AccordionContent };
