import { useCallback } from "react";
import { sharedState } from "@checkstack/common";
import { SHELL_BOTTOM_BAR_ATTR, SHELL_BOTTOM_OFFSET_VAR } from "./shell-scroll";

/** The pinned bars on the page (this browser tab) and the height each covers. */
const covering = sharedState({
  key: "ui.shellBottomBars",
  create: () => new Map<HTMLElement, number>(),
});

/** A page can hold several pinned bars, one per form: the tallest one counts. */
function publishTallest(): void {
  const { style } = document.documentElement;
  if (covering.size === 0) style.removeProperty(SHELL_BOTTOM_OFFSET_VAR);
  else style.setProperty(SHELL_BOTTOM_OFFSET_VAR, `${Math.max(...covering.values())}px`);
}

/**
 * Ref for a bar that is pinned to the bottom of the page (a save bar). It
 * publishes the height the bar covers as `--shell-bottom-offset`, and the page
 * keeps that much free when it scrolls to something, so a focused control never
 * ends up under the bar. A bar that is not pinned at this width, or that sits
 * in a dialog, covers nothing of the page.
 */
export function useShellBottomBar(): (element: HTMLElement | null) => (() => void) | undefined {
  return useCallback((element) => {
    if (!element || element.closest("[role=dialog]")) return;
    element.setAttribute(SHELL_BOTTOM_BAR_ATTR, "");
    const publish = () => {
      const { position, bottom } = getComputedStyle(element);
      if (position === "sticky") {
        covering.set(element, Math.ceil(element.offsetHeight + (Number.parseFloat(bottom) || 0)));
      } else {
        covering.delete(element);
      }
      publishTallest();
    };
    publish();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(publish);
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      covering.delete(element);
      publishTallest();
    };
  }, []);
}
