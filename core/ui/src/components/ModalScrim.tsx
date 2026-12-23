import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cn } from "../utils";
import type { PrimitiveBoxProps } from "./primitive-props";
import { usePerformance } from "./PerformanceProvider";
import { OVERLAY_ENTER_ANIMATION } from "./overlayAnimation";
import { scrimStack, type ScrimVeil } from "./scrimStack";

const VEIL_CLASS: Record<ScrimVeil, string> = {
  base: "bg-scrim",
  stacked: "bg-scrim opacity-75",
  none: "bg-transparent",
};

/**
 * The backdrop behind a Dialog or Sheet. Uses the `scrim` token, which is a
 * dark veil in both themes. A modal on top of another one lays its own, lighter
 * veil over it; deeper stacks add no more (see `scrimStack.ts`).
 */
export const ModalScrim = React.forwardRef<
  HTMLDivElement,
  PrimitiveBoxProps & { forceMount?: true }
>(({ className, ...props }, ref) => {
  const { isLowPower } = usePerformance();
  const id = React.useId();
  React.useLayoutEffect(() => scrimStack.register(id), [id]);
  React.useSyncExternalStore(
    scrimStack.subscribe,
    scrimStack.version,
    scrimStack.version,
  );
  const veil = scrimStack.veilOf(id);
  return (
    <DialogPrimitive.Overlay
      ref={ref}
      data-scrim={veil}
      className={cn(
        // No blur (Porcelain: no glass).
        "fixed inset-0 z-50",
        VEIL_CLASS[veil],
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
