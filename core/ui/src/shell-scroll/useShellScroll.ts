import { useSyncExternalStore } from "react";
import {
  getShellScrollElement,
  isShellPageScroll,
  SHELL_DESKTOP_QUERY,
} from "./shell-scroll";

function subscribe(onChange: () => void): () => void {
  if (typeof matchMedia === "undefined") return () => {};
  const query = matchMedia(SHELL_DESKTOP_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/**
 * Which element scrolls the page, and whether that is the document. Re-renders
 * when the viewport crosses the lg breakpoint (the shell flips between
 * document scrolling and `<main>` scrolling). Read the element lazily
 * (`getShellScrollElement()`) inside effects and handlers; this hook is for
 * render-time branching.
 */
export function useShellScrollContainer(): {
  isPageScroll: boolean;
  getElement: () => HTMLElement;
} {
  const isPageScroll = useSyncExternalStore(
    subscribe,
    () => isShellPageScroll(),
    () => true,
  );
  return { isPageScroll, getElement: getShellScrollElement };
}
