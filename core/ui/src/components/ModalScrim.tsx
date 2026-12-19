import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cn } from "../utils";
import { usePerformance } from "./PerformanceProvider";
import { OVERLAY_ENTER_ANIMATION } from "./overlayAnimation";
import { scrimStack } from "./scrimStack";

/**
 * The backdrop behind a Dialog or Sheet. Uses the `scrim` token, which is a
 * dark veil in both themes, and only the oldest open modal tints the page, so
 * stacked modals never darken it twice (see `scrimStack.ts`).
 */
export const ModalScrim = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => {
  const { isLowPower } = usePerformance();
  const id = React.useId();
  React.useLayoutEffect(() => scrimStack.register(id), [id]);
  React.useSyncExternalStore(
    scrimStack.subscribe,
    scrimStack.version,
    scrimStack.version,
  );
  const tinted = scrimStack.isTinted(id);
  return (
    <DialogPrimitive.Overlay
      ref={ref}
      data-scrim={tinted ? "tinted" : "clear"}
      className={cn(
        // No blur (Porcelain: no glass).
        "fixed inset-0 z-50",
        tinted ? "bg-scrim" : "bg-transparent",
        // Enter-only animation; see `overlayAnimation.ts` for why the overlay
        // must NOT animate out (orphaned-scrim bug). The Content animates out.
        !isLowPower && OVERLAY_ENTER_ANIMATION,
        className,
      )}
      {...props}
    />
  );
});
ModalScrim.displayName = "ModalScrim";
