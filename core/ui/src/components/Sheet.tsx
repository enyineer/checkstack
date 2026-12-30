import * as React from "react";
import { isEscapeOwnedByOpenCombobox } from "./escape-guard";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cva } from "class-variance-authority";
import { X } from "lucide-react";
import { cn } from "../utils";
import { usePerformance } from "./PerformanceProvider";
import { PortalContainerContext } from "./portalContainer";
import { ModalScrim } from "./ModalScrim";
import { IconButton } from "./IconButton";
import { sheetInitialFocus } from "./sheetInitialFocus";
import {
  OverlayNavigationProvider,
  useClosingOverlayRoot,
  useOverlayContentNavigation,
  type CloseOnNavigateProps,
} from "./closeOnNavigate";
import type {
  DialogDescriptionProps,
  DialogPortalProps,
  DialogProps,
  DialogTitleProps,
  LayerContentProps,
  PrimitiveButtonProps,
} from "./primitive-props";

const Sheet: React.FC<DialogProps & CloseOnNavigateProps> = ({
  open,
  defaultOpen,
  onOpenChange,
  closeOnNavigate,
  ...props
}) => {
  const overlay = useClosingOverlayRoot({ open, defaultOpen, onOpenChange, closeOnNavigate });
  return (
    <OverlayNavigationProvider value={overlay.navigation}>
      <DialogPrimitive.Root {...props} open={overlay.open} onOpenChange={overlay.setOpen} />
    </OverlayNavigationProvider>
  );
};
const SheetTrigger: React.ForwardRefExoticComponent<
  PrimitiveButtonProps & React.RefAttributes<HTMLButtonElement>
> = DialogPrimitive.Trigger;
/** @public Closes the sheet from a button of your own. */
const SheetClose: React.ForwardRefExoticComponent<
  PrimitiveButtonProps & React.RefAttributes<HTMLButtonElement>
> = DialogPrimitive.Close;
const SheetPortal: React.FC<DialogPortalProps> = DialogPrimitive.Portal;

const SheetOverlay = ModalScrim;

const sheetContentVariants = cva(
  // A sheet is its own scrollport: sticky children pin to ITS top, so it
  // resets the shell top-bar offset (see shell-scroll).
  // The sheet itself takes the first focus when it does not start with a field,
  // so it draws no outline around the whole panel.
  "fixed z-50 flex flex-col outline-none bg-card shadow-float border-l border-border [--page-gutter:0px] [--shell-top-offset:0px]",
  {
    variants: {
      size: {
        md: "w-full sm:max-w-lg",
        lg: "w-full sm:max-w-2xl",
        xl: "w-full sm:max-w-4xl",
        full: "w-full",
      },
    },
    defaultVariants: {
      size: "md",
    },
  },
);

interface SheetContentProps extends LayerContentProps {
  size?: "md" | "lg" | "xl" | "full";

  /**
   * Which edge the sheet rises from. `right` (default) is a drawer; `bottom`
   * is a sheet for a phone, bounded to 88% of the visible height.
   */
  side?: "right" | "bottom";
}

const SheetContent = React.forwardRef<
  HTMLDivElement,
  SheetContentProps
>(({ className, children, size, side = "right", onEscapeKeyDown, onOpenAutoFocus, onClickCapture, onCloseAutoFocus, ...props }, ref) => {
  const { isLowPower } = usePerformance();
  const navigation = useOverlayContentNavigation({ onClickCapture, onCloseAutoFocus });
  // Expose the content element so popovers/comboboxes rendered inside the
  // sheet portal INTO it — otherwise the modal scroll-lock blocks their
  // internal scrolling (a popover portaled to body is outside the dialog).
  const [content, setContent] = React.useState<HTMLDivElement | null>(null);
  const setRefs = React.useCallback(
    (node: HTMLDivElement | null) => {
      setContent(node);
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  return (
    <SheetPortal>
      <SheetOverlay />
      <DialogPrimitive.Content
        ref={setRefs}
        className={cn(
          sheetContentVariants({ size }),
          side === "bottom"
            ? [
                // A bottom sheet: full width, as tall as its content up to 88% of the
                // visible viewport, clear of the system gesture bar.
                "inset-x-0 bottom-[env(safe-area-inset-bottom)] top-auto h-auto max-h-[calc(88dvh-env(safe-area-inset-bottom))] rounded-t-lg border-l-0 border-t",
                !isLowPower &&
                  "duration-300 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
              ]
            : [
                // Bound the height to the DYNAMIC viewport (not the layout viewport),
                // so on mobile the drawer ends at the visible bottom instead of behind
                // the browser URL bar - otherwise its trailing content (e.g. the last
                // nav items) is unreachable. Top-anchored; `dvh` tracks the chrome.
                // The safe-area insets (0 on desktop) keep the drawer clear of a
                // notch and the system gesture bar (viewport-fit=cover).
                "top-[env(safe-area-inset-top)] right-[env(safe-area-inset-right)] h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom))] max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom))]",
                !isLowPower &&
                  "duration-300 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right",
              ],
          className,
        )}
        {...props}
        {...navigation}
        onOpenAutoFocus={(event) => {
          onOpenAutoFocus?.(event);
          if (event.defaultPrevented) return;
          // The first field, or the sheet itself; never a button, which could
          // be "Delete" (see sheetInitialFocus.ts).
          const sheet = event.target instanceof HTMLElement ? event.target : content;
          if (!sheet) return;
          event.preventDefault();
          (sheetInitialFocus({ sheet }) ?? sheet).focus({ preventScroll: true });
        }}
        onEscapeKeyDown={(event) => {
          // An open suggestion list inside the sheet owns this Escape.
          if (isEscapeOwnedByOpenCombobox(event.target)) {
            event.preventDefault();
            return;
          }
          onEscapeKeyDown?.(event);
        }}
      >
        <PortalContainerContext.Provider value={content}>
          {children}
          <DialogPrimitive.Close asChild>
            <IconButton
              label="Close"
              icon={<X aria-hidden />}
              className="absolute right-2 top-2"
            />
          </DialogPrimitive.Close>
        </PortalContainerContext.Provider>
      </DialogPrimitive.Content>
    </SheetPortal>
  );
});
SheetContent.displayName = "SheetContent";

const SheetHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col gap-1.5 p-6 pb-4 border-b border-border",
      className,
    )}
    {...props}
  />
);
SheetHeader.displayName = "SheetHeader";

const SheetTitle = React.forwardRef<
  HTMLHeadingElement,
  DialogTitleProps
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("pr-6 text-lg font-semibold [overflow-wrap:anywhere]", className)}
    {...props}
  />
));
SheetTitle.displayName = "SheetTitle";

const SheetDescription = React.forwardRef<
  HTMLParagraphElement,
  DialogDescriptionProps
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
SheetDescription.displayName = "SheetDescription";

const SheetBody = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex-1 overflow-y-auto p-6", className)} {...props} />
);
SheetBody.displayName = "SheetBody";

export {
  Sheet,
  SheetPortal,
  SheetOverlay,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetBody,
  SheetTitle,
  SheetDescription,
};
