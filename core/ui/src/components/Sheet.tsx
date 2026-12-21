import * as React from "react";
import { isEscapeOwnedByOpenCombobox } from "./escape-guard";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import { cn, focusRing } from "../utils";
import { usePerformance } from "./PerformanceProvider";
import { PortalContainerContext } from "./portalContainer";
import { ModalScrim } from "./ModalScrim";

const Sheet = DialogPrimitive.Root;
const SheetTrigger = DialogPrimitive.Trigger;
const SheetClose = DialogPrimitive.Close;
const SheetPortal = DialogPrimitive.Portal;

const SheetOverlay = ModalScrim;

const sheetContentVariants = cva(
  // A sheet is its own scrollport: sticky children pin to ITS top, so it
  // resets the shell top-bar offset (see shell-scroll).
  "fixed z-50 flex flex-col bg-card shadow-float border-l border-border [--shell-top-offset:0px]",
  {
    variants: {
      size: {
        default: "w-full sm:max-w-lg",
        lg: "w-full sm:max-w-2xl",
        xl: "w-full sm:max-w-4xl",
        full: "w-full",
      },
    },
    defaultVariants: {
      size: "default",
    },
  },
);

interface SheetContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>,
    VariantProps<typeof sheetContentVariants> {
  /**
   * Which edge the sheet rises from. `right` (default) is a drawer; `bottom`
   * is a sheet for a phone, bounded to 88% of the visible height.
   */
  side?: "right" | "bottom";
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Whether the sheet's own content (not its corner close button) has anything to focus. */
function sheetHasFocusableBody(content: HTMLElement | null): boolean {
  if (!content) return true;
  for (const element of content.querySelectorAll(FOCUSABLE_SELECTOR)) {
    if ((element as HTMLElement).dataset.sheetClose !== undefined) continue;
    return true;
  }
  return false;
}

const SheetContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  SheetContentProps
>(({ className, children, size, side = "right", onEscapeKeyDown, onOpenAutoFocus, ...props }, ref) => {
  const { isLowPower } = usePerformance();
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
        onOpenAutoFocus={(event) => {
          onOpenAutoFocus?.(event);
          if (event.defaultPrevented) return;
          // A sheet with nothing focusable in its body would hand initial
          // focus to the corner close button and draw a focus ring on it the
          // moment it opens. Focus the sheet itself instead.
          const sheet = event.target instanceof HTMLElement ? event.target : content;
          if (!sheetHasFocusableBody(sheet)) {
            event.preventDefault();
            sheet?.focus({ preventScroll: true });
          }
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
          <DialogPrimitive.Close data-sheet-close="" className={cn("absolute right-4 top-4 rounded-sm opacity-70 transition-opacity hover:opacity-100", focusRing)}>
            <X className="h-4 w-4" />
            <span className="sr-only">Close</span>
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
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold", className)}
    {...props}
  />
));
SheetTitle.displayName = "SheetTitle";

const SheetDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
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
