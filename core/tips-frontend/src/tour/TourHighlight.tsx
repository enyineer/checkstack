import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router";
import { useShellNavigation } from "@checkstack/frontend-api";
import { TOUR_ANCHOR_ATTRIBUTE } from "@checkstack/tips-common";
import { cn, usePerformance } from "@checkstack/ui";
import { findAnchorElement } from "./anchor";
import {
  giveUpDelay,
  sameBox,
  shouldKeepSettling,
  shouldRequestReveal,
  type AnchorStatus,
} from "./highlight.logic";

const RING_PADDING = 4;
/** The attributes that change what is shown, and where. */
const LAYOUT_ATTRIBUTES = ["class", "style", "hidden", "open", "data-state", "aria-expanded"];

/**
 * A ring on the real element a step names (a `data-tour` anchor). The ring is a
 * fixed overlay: it never touches the element's own styles and never blocks
 * clicks. Under `isLowPower` (reduce motion, OS preference) it is a static
 * ring with an instant scroll; otherwise it pulses gently.
 *
 * `showNonce` counts "Show me where" presses (0: none yet). An explicit
 * request that cannot find a sidebar entry asks the shell to reveal it (open
 * the drawer, unfold the group), then waits for it. Whatever the outcome,
 * `onStatus` reports it, so the step can say "this is on another page"
 * instead of showing nothing. Closing the drawer, or pressing the ringed
 * element, ends the highlight.
 */
export function TourHighlight({
  anchor,
  showNonce = 0,
  onStatus,
}: {
  anchor: string | undefined;
  showNonce?: number;
  onStatus?: (props: { status: AnchorStatus; nonce: number }) => void;
}): React.ReactPortal | null {
  const { isLowPower } = usePerformance();
  const { pathname } = useLocation();
  const { reveal, revealNavEntry, clearReveal } = useShellNavigation();
  const [rect, setRect] = useState<DOMRect | undefined>();
  const [dismissedKey, setDismissedKey] = useState<string | undefined>();
  const key = `${anchor ?? ""}:${showNonce}`;
  const dismissed = dismissedKey === key;

  // The shell hooks change identity with its state; the effect below must not
  // re-run (and re-reveal) because of that.
  const shell = useRef({ revealNavEntry, clearReveal, onStatus });
  shell.current = { revealNavEntry, clearReveal, onStatus };
  const requestedNonceRef = useRef(0);
  const revealActiveRef = useRef(false);

  // The shell ended the reveal (the person closed the drawer): the entry is
  // out of view, so the ring goes with it.
  useEffect(() => {
    if (reveal === undefined && revealActiveRef.current) {
      revealActiveRef.current = false;
      setDismissedKey(key);
    } else if (reveal !== undefined) {
      revealActiveRef.current = true;
    }
  }, [reveal, key]);

  useEffect(() => {
    if (!anchor || dismissed) {
      setRect(undefined);
      return;
    }
    const explicit = showNonce > 0;
    let element: HTMLElement | undefined;
    let observer: MutationObserver | undefined;
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    let frame: number | undefined;
    let lookFrame: number | undefined;
    let revealed = false;
    let reported = false;

    const report = (status: AnchorStatus): void => {
      if (!explicit || reported) return;
      reported = true;
      shell.current.onStatus?.({ status, nonce: showNonce });
    };
    const measure = (): void => {
      // The sidebar replaces its entries when it renders again: follow the new
      // one. An element that left the page has an empty box at 0,0, which would
      // stay on screen as a tiny ring in the corner.
      if (element && !element.isConnected) {
        element = findAnchorElement({ anchor, root: document });
      }
      const next = element?.getBoundingClientRect();
      // An unchanged box keeps its object, so looking again costs no render.
      setRect((shown) =>
        shown && next && sameBox({ a: shown, b: next }) ? shown : next,
      );
    };
    // The page can move the element without a scroll or a resize: a banner
    // above it goes away, a list above it fills. Whatever changes the page's
    // content or size, look again once in the next frame.
    let followFrame: number | undefined;
    const follow = (): void => {
      if (followFrame !== undefined) return;
      followFrame = requestAnimationFrame(() => {
        followFrame = undefined;
        measure();
      });
    };
    const contentObserver = new MutationObserver(follow);
    contentObserver.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: LAYOUT_ATTRIBUTES,
    });
    const sizeObserver =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(follow);
    sizeObserver?.observe(document.body);
    // A drawer slides in: follow the entry until it stops moving (and for a
    // minimum time, as its animation may start late on a busy machine).
    const settle = (): void => {
      let last = element?.getBoundingClientRect();
      let still = 0;
      const startedAt = performance.now();
      const step = (): void => {
        if (!element || !last) return;
        const now = element.getBoundingClientRect();
        still = sameBox({ a: now, b: last }) ? still + 1 : 0;
        last = now;
        measure();
        if (
          shouldKeepSettling({
            stillFrames: still,
            elapsedMs: performance.now() - startedAt,
          })
        ) {
          frame = requestAnimationFrame(step);
        }
      };
      frame = requestAnimationFrame(step);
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
        if (!isLowPower || revealActiveRef.current) settle();
      }
      measure();
      report("found");
      return true;
    };

    // Pressing the ringed element is the answer: the highlight is done. Listened
    // for on the document, because the sidebar replaces its entries when it
    // renders again, and a listener on the element would go with it.
    const onClick = (event: MouseEvent): void => {
      if (!(event.target instanceof Element)) return;
      const pressed = event.target.closest(`[${TOUR_ANCHOR_ATTRIBUTE}]`);
      if (pressed?.getAttribute(TOUR_ANCHOR_ATTRIBUTE) !== anchor) return;
      setDismissedKey(key);
      revealActiveRef.current = false;
      shell.current.clearReveal();
    };
    document.addEventListener("click", onClick, true);

    const found = locate();
    if (
      shouldRequestReveal({
        anchor,
        found,
        explicit,
        alreadyRequested: requestedNonceRef.current === showNonce,
      })
    ) {
      requestedNonceRef.current = showNonce;
      revealActiveRef.current = true;
      shell.current.revealNavEntry({ anchor });
    }
    if (!found) {
      // The page may still be rendering (or the drawer opening): watch for
      // the element, but only for a moment (no polling, nothing left running
      // afterwards).
      const look = (): void => {
        if (locate()) observer?.disconnect();
      };
      observer = new MutationObserver(() => {
        look();
        // An entry can be added first and shown a moment later (an unfolding
        // group), so look once more after the browser has laid it out.
        if (element || lookFrame !== undefined) return;
        lookFrame = requestAnimationFrame(() => {
          lookFrame = undefined;
          if (!element) look();
        });
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: LAYOUT_ATTRIBUTES,
      });
      giveUp = setTimeout(() => {
        observer?.disconnect();
        if (!element) {
          report("missing");
          // Nothing was found: do not leave the drawer open on an empty list.
          if (revealActiveRef.current) {
            revealActiveRef.current = false;
            shell.current.clearReveal();
          }
        }
      }, giveUpDelay({ explicit }));
    }
    globalThis.addEventListener("resize", measure);
    globalThis.addEventListener("scroll", measure, true);
    // A slide-in that finishes after the follow loop gave up still lands the
    // ring: the entry's final box is measured when the animation ends.
    globalThis.addEventListener("animationend", measure, true);
    globalThis.addEventListener("transitionend", measure, true);
    // An image that loads above the element pushes it down.
    globalThis.addEventListener("load", follow, true);
    return () => {
      observer?.disconnect();
      contentObserver.disconnect();
      sizeObserver?.disconnect();
      if (followFrame !== undefined) cancelAnimationFrame(followFrame);
      globalThis.removeEventListener("load", follow, true);
      if (giveUp) clearTimeout(giveUp);
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (lookFrame !== undefined) cancelAnimationFrame(lookFrame);
      document.removeEventListener("click", onClick, true);
      globalThis.removeEventListener("resize", measure);
      globalThis.removeEventListener("scroll", measure, true);
      globalThis.removeEventListener("animationend", measure, true);
      globalThis.removeEventListener("transitionend", measure, true);
    };
  }, [anchor, pathname, isLowPower, showNonce, dismissed, key]);

  // Leaving the step (or the tour) hands the sidebar back.
  useEffect(
    () => () => {
      if (revealActiveRef.current) {
        revealActiveRef.current = false;
        shell.current.clearReveal();
      }
    },
    [anchor],
  );

  if (!rect || dismissed || typeof document === "undefined") return null;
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
