import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router";
import { cn, usePerformance } from "@checkstack/ui";
import { findAnchorElement } from "./anchor";

const RING_PADDING = 4;
const GIVE_UP_AFTER_MS = 5000;

/**
 * A ring on the real element a step names (a `data-tour` anchor). The ring is a
 * fixed overlay: it never touches the element's own styles and never blocks
 * clicks. Under `isLowPower` (reduce motion, OS preference) it is a static
 * ring with an instant scroll; otherwise it pulses gently. When the element is
 * not on the page the ring simply is not drawn (the step stays readable).
 */
export function TourHighlight({
  anchor,
}: {
  anchor: string | undefined;
}): React.ReactPortal | null {
  const { isLowPower } = usePerformance();
  const { pathname } = useLocation();
  const [rect, setRect] = useState<DOMRect | undefined>();

  useEffect(() => {
    if (!anchor) {
      setRect(undefined);
      return;
    }
    let element: HTMLElement | undefined;
    let observer: MutationObserver | undefined;
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    let revealed = false;

    const measure = (): void => {
      setRect(element ? element.getBoundingClientRect() : undefined);
    };
    const locate = (): boolean => {
      element = findAnchorElement({ anchor, root: document });
      if (!element) {
        setRect(undefined);
        return false;
      }
      if (!revealed) {
        revealed = true;
        element.scrollIntoView({
          block: "nearest",
          behavior: isLowPower ? "auto" : "smooth",
        });
      }
      measure();
      return true;
    };

    if (!locate()) {
      // The page may still be rendering: watch for the element, but only for a
      // moment (no polling, nothing left running afterwards).
      observer = new MutationObserver(() => {
        if (locate()) observer?.disconnect();
      });
      observer.observe(document.body, { childList: true, subtree: true });
      giveUp = setTimeout(() => observer?.disconnect(), GIVE_UP_AFTER_MS);
    }
    globalThis.addEventListener("resize", measure);
    globalThis.addEventListener("scroll", measure, true);
    return () => {
      observer?.disconnect();
      if (giveUp) clearTimeout(giveUp);
      globalThis.removeEventListener("resize", measure);
      globalThis.removeEventListener("scroll", measure, true);
    };
  }, [anchor, pathname, isLowPower]);

  if (!rect || typeof document === "undefined") return null;
  return createPortal(
    <div
      aria-hidden
      data-testid="tour-highlight"
      className={cn(
        "pointer-events-none fixed z-[60] rounded-md ring-2 ring-link ring-offset-2 ring-offset-background",
        !isLowPower && "animate-pulse",
      )}
      style={{
        top: rect.top - RING_PADDING,
        left: rect.left - RING_PADDING,
        width: rect.width + RING_PADDING * 2,
        height: rect.height + RING_PADDING * 2,
      }}
    />,
    document.body,
  );
}
