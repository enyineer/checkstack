import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { cn } from "../utils";
import { usePerformance } from "./PerformanceProvider";
import { usePortalContainer } from "./portalContainer";
import {
  OverlayNavigationProvider,
  useClosingOverlayRoot,
  useOverlayContentNavigation,
  type CloseOnNavigateProps,
} from "./closeOnNavigate";
import type {
  LayerContentProps,
  LayerPositionProps,
  PopoverAnchorProps,
  PopoverProps,
  PrimitiveButtonProps,
} from "./primitive-props";

const Popover: React.FC<PopoverProps & CloseOnNavigateProps> = ({
  open,
  defaultOpen,
  onOpenChange,
  closeOnNavigate,
  ...props
}) => {
  const overlay = useClosingOverlayRoot({ open, defaultOpen, onOpenChange, closeOnNavigate });
  return (
    <OverlayNavigationProvider value={overlay.navigation}>
      <PopoverPrimitive.Root {...props} open={overlay.open} onOpenChange={overlay.setOpen} />
    </OverlayNavigationProvider>
  );
};
const PopoverTrigger: React.ForwardRefExoticComponent<
  PrimitiveButtonProps & React.RefAttributes<HTMLButtonElement>
> = PopoverPrimitive.Trigger;
const PopoverAnchor: React.ForwardRefExoticComponent<
  PopoverAnchorProps & React.RefAttributes<HTMLDivElement>
> = PopoverPrimitive.Anchor;
/** @public Closes the popover from a control of your own. */
const PopoverClose: React.ForwardRefExoticComponent<
  PrimitiveButtonProps & React.RefAttributes<HTMLButtonElement>
> = PopoverPrimitive.Close;

interface PopoverContentProps extends LayerContentProps, LayerPositionProps {
  /**
   * No padding, for a menu, a listbox or a panel that lays out its own rows
   * and borders. Text and form content keep the default padding.
   */
  flush?: boolean;
}

/** Distance the content keeps from every edge of the screen, in px. */
const COLLISION_PADDING = 12;

const PopoverContent = React.forwardRef<
  HTMLDivElement,
  PopoverContentProps
>(({ className, align = "end", sideOffset = 8, collisionPadding = COLLISION_PADDING, flush = false, onClickCapture, onCloseAutoFocus, ...props }, ref) => {
  const { isLowPower } = usePerformance();
  const navigation = useOverlayContentNavigation({ onClickCapture, onCloseAutoFocus });
  // When inside a modal Sheet/Dialog, portal into its content so the dialog's
  // scroll-lock doesn't block this popover's internal scroll. Outside a
  // Sheet/Dialog the container is null and Radix portals to `body` as usual.
  const portalContainer = usePortalContainer();
  return (
    <PopoverPrimitive.Portal container={portalContainer ?? undefined}>
      <PopoverPrimitive.Content
        ref={ref}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          "z-50 rounded-md border border-border bg-popover text-popover-foreground shadow-float outline-none",
          flush ? "p-0" : "p-3",
          !isLowPower &&
            "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
          className,
        )}
        {...props}
        {...navigation}
      />
    </PopoverPrimitive.Portal>
  );
});
PopoverContent.displayName = "PopoverContent";

export {
  Popover,
  PopoverTrigger,
  PopoverAnchor,
  PopoverClose,
  PopoverContent,
};
