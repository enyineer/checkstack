import * as React from "react";
import { isEscapeOwnedByOpenCombobox } from "./escape-guard";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cva } from "class-variance-authority";
import { X } from "lucide-react";
import { cn } from "../utils";
import { usePerformance } from "./PerformanceProvider";
import { PortalContainerContext } from "./portalContainer";
import { ModalScrim } from "./ModalScrim";
import { Button, type ButtonProps } from "./Button";
import { CancelButton } from "./CancelButton";
import { IconButton } from "./IconButton";
import { dialogWrapperClass, type DialogAnchor } from "./dialogAnchor";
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

const Dialog: React.FC<DialogProps & CloseOnNavigateProps> = ({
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

const DialogTrigger: React.ForwardRefExoticComponent<
  PrimitiveButtonProps & React.RefAttributes<HTMLButtonElement>
> = DialogPrimitive.Trigger;

const DialogPortal: React.FC<DialogPortalProps> = DialogPrimitive.Portal;

/** @public Closes the dialog from a button of your own. */
const DialogClose: React.ForwardRefExoticComponent<
  PrimitiveButtonProps & React.RefAttributes<HTMLButtonElement>
> = DialogPrimitive.Close;

const DialogOverlay = ModalScrim;

const dialogContentVariants = cva(
  "w-full outline-none border border-border bg-card text-foreground p-6 shadow-float sm:rounded-lg max-h-[85dvh] overflow-y-auto overflow-x-visible [--page-gutter:0px] [--shell-top-offset:0px]",
  {
    variants: {
      size: {
        sm: "max-w-sm",
        md: "max-w-lg",
        lg: "max-w-2xl",
        xl: "max-w-4xl",
        full: "max-w-[90vw]",
      },
    },
    defaultVariants: {
      size: "md",
    },
  },
);

interface DialogContentProps extends LayerContentProps {
  size?: "sm" | "md" | "lg" | "xl" | "full";
}

interface DialogContentExtraProps {
  hideCloseButton?: boolean;
  /**
   * The close button is shown but does nothing: an action runs that closing
   * the dialog would not stop. Ignore `onOpenChange(false)` as well then.
   */
  closeDisabled?: boolean;
  /**
   * Vertical placement. Use `"top"` for a dialog whose content grows after it
   * opens (async pickers), so its controls do not jump under the pointer.
   */
  anchor?: DialogAnchor;
  /**
   * Edge-to-edge content: no padding and no gap, for a dialog that lays out
   * its own panes and borders. Use this instead of `className="p-0"`, which
   * leaves the body's focus-ring gutter hanging outside the dialog and makes
   * it scroll sideways.
   */
  flush?: boolean;
}

const DialogContent = React.forwardRef<
  HTMLDivElement,
  DialogContentProps & DialogContentExtraProps
>(({ className, children, size, hideCloseButton, closeDisabled = false, anchor = "center", flush = false, onEscapeKeyDown, onClickCapture, onCloseAutoFocus, ...props }, ref) => {
  const { isLowPower } = usePerformance();
  const navigation = useOverlayContentNavigation({ onClickCapture, onCloseAutoFocus });
  // Expose the content element so popovers/comboboxes inside the dialog portal
  // INTO it, otherwise the modal scroll-lock blocks their internal scrolling.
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
    <DialogPortal>
      <DialogOverlay />
      <div className={dialogWrapperClass({ anchor })}>
        <DialogPrimitive.Content
          ref={setRefs}
          className={cn(
            "pointer-events-auto relative",
            dialogContentVariants({ size }),
            flush && "p-0",
            !isLowPower &&
              "duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
            className,
          )}
          {...props}
          {...navigation}
          onEscapeKeyDown={(event) => {
            // An open suggestion list inside the dialog owns this Escape.
            if (isEscapeOwnedByOpenCombobox(event.target)) {
              event.preventDefault();
              return;
            }
            onEscapeKeyDown?.(event);
          }}
        >
          <PortalContainerContext.Provider value={content}>
            {/* `min-h-0 flex-1` lets this wrapper fill the height when a
                consumer makes `DialogContent` a tall flex column (e.g. the
                CodeEditor popout, so a `fillHeight` editor fills the body).
                Inert for the default (non-flex) dialog: `flex-1` only affects
                flex items, and `min-h-0` is the block default. */}
            <div
              className={cn(
                "flex min-h-0 flex-1 flex-col",
                // The gutter keeps focus rings at the edge visible inside the
                // scrolling content; it lives in the padding, so a flush
                // dialog (no padding) must not have it.
                flush ? "gap-0" : "-mx-2 px-2 gap-6",
                // The gap above a footer that sits directly in the body; its own
                // margin is for a footer inside a `<form>`.
                "[&>[data-dialog-footer]]:mt-0",
              )}
            >
              {children}
            </div>
            {!hideCloseButton && (
              <DialogPrimitive.Close asChild>
                <IconButton
                  label="Close"
                  icon={<X aria-hidden />}
                  disabled={closeDisabled}
                  className="absolute right-2 top-2"
                />
              </DialogPrimitive.Close>
            )}
          </PortalContainerContext.Provider>
        </DialogPrimitive.Content>
      </div>
    </DialogPortal>
  );
});
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col space-y-1.5 text-left",
      className,
    )}
    {...props}
  />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    data-dialog-footer=""
    className={cn(
      // Sticky: a long form keeps its Save/Cancel in view at the bottom of
      // the scrolling dialog instead of below the fold (UX critic M16). It
      // sticks to the dialog's bottom EDGE, not its padding edge, and covers
      // the bottom padding itself, so the form never shows through below it.
      // `!` on the bottom margin: a form around it with `space-y-*` sets the
      // margin of its children, which left an empty strip under the buttons.
      // shell-sticky-ok: pins inside the dialog, not to the page
      "sticky -bottom-6 z-10 -mx-6 !-mb-6 mt-6 flex flex-col-reverse gap-2 border-t border-border bg-card px-6 pb-6 pt-4 sm:flex-row sm:justify-end sm:gap-0 sm:space-x-2",
      className,
    )}
    {...props}
  />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  HTMLHeadingElement,
  DialogTitleProps
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      // `pr-6`: the close button sits in this corner. A long name wraps.
      "pr-6 text-lg font-semibold leading-tight tracking-tight [overflow-wrap:anywhere]",
      className,
    )}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  HTMLParagraphElement,
  DialogDescriptionProps
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

/**
 * The {@link CancelButton} of a dialog footer: closes the dialog, and runs
 * `onClick` first when given (reset a draft, ...).
 */
const DialogCancel = React.forwardRef<
  HTMLButtonElement,
  Omit<ButtonProps, "asChild" | "variant"> & {
    /** `primary` only where staying is the main answer ("Keep editing"). */
    variant?: "secondary" | "primary";
  }
>(({ children = "Cancel", variant = "secondary", ...props }, ref) => (
  <DialogPrimitive.Close asChild>
    {variant === "primary" ? (
      <Button ref={ref} {...props}>
        {children}
      </Button>
    ) : (
      <CancelButton ref={ref} {...props}>
        {children}
      </CancelButton>
    )}
  </DialogPrimitive.Close>
));
DialogCancel.displayName = "DialogCancel";

export {
  DialogCancel,
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
