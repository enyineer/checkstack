import * as React from "react";
import { cn } from "../../utils";
import {
  findStickyBlocker,
  horizontalScrollState,
  sameScrollState,
  type HorizontalScrollState,
} from "./table-scroll.logic";

const NO_OVERFLOW: HorizontalScrollState = {
  overflowing: false,
  moreLeft: false,
  moreRight: false,
};

export interface TableScrollerProps {
  /** Accessible name of the scroll region, e.g. "Systems". */
  ariaLabel?: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * The scroll container of every table. A table wider than its column scrolls
 * sideways WITHOUT a second vertical scroll area (nested scroll areas are hard
 * to use), and the sideways scroll stays reachable on a long table:
 *
 * - The horizontal scrollbar is a copy that sticks to the bottom of the
 *   screen while the table's own bottom is off-screen, so a mouse user never
 *   has to scroll to the end of the table first. It sits right under the
 *   table once the table ends.
 * - The region is focusable (`role="region"`, `tabIndex=0`, a name) only
 *   while it overflows, so keyboard users scroll it with the arrow keys.
 * - A solid edge line shows that more columns are hidden to the left or
 * right (Porcelain is flat: no shadows or gradients).
 *
 * Shift + mouse wheel scrolls sideways as usual. A clipping or scrolling
 * ancestor (`overflow-hidden`, `overflow-x-auto`) would trap the scrollbar:
 * use `overflow-clip` for rounded corners instead (development builds warn).
 */
export function TableScroller({
  ariaLabel = "Table",
  className,
  children,
}: TableScrollerProps): React.ReactElement {
  const scrollerRef = React.useRef<HTMLDivElement>(null);
  const proxyRef = React.useRef<HTMLDivElement>(null);
  const proxyTrackRef = React.useRef<HTMLDivElement>(null);
  const [state, setState] = React.useState<HorizontalScrollState>(NO_OVERFLOW);

  const measure = React.useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const next = horizontalScrollState({
      scrollLeft: scroller.scrollLeft,
      scrollWidth: scroller.scrollWidth,
      clientWidth: scroller.clientWidth,
    });
    setState((previous) => (sameScrollState(previous, next) ? previous : next));
    if (proxyTrackRef.current) {
      proxyTrackRef.current.style.width = `${scroller.scrollWidth}px`;
    }
    if (proxyRef.current && proxyRef.current.scrollLeft !== scroller.scrollLeft) {
      proxyRef.current.scrollLeft = scroller.scrollLeft;
    }
  }, []);

  React.useLayoutEffect(() => {
    measure();
    const scroller = scrollerRef.current;
    if (!scroller || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(scroller);
    for (const child of scroller.children) observer.observe(child);
    return () => observer.disconnect();
  }, [measure]);

  // The proxy mounts once the table overflows: size and align it then. In
  // development, name a clipping wrapper that keeps it from sticking.
  React.useLayoutEffect(() => {
    if (!state.overflowing) return;
    measure();
    const scroller = scrollerRef.current;
    if (!import.meta.env?.DEV || !scroller?.parentElement) return;
    const elements: HTMLElement[] = [];
    for (let el = scroller.parentElement.parentElement; el; el = el.parentElement) {
      elements.push(el);
    }
    const blocker = findStickyBlocker({
      ancestors: elements.map((el) => {
        const style = getComputedStyle(el);
        return {
          overflowX: style.overflowX,
          overflowY: style.overflowY,
          scrollsVertically: el.scrollHeight > el.clientHeight,
        };
      }),
    });
    if (blocker >= 0) {
      console.warn(
        "[TableScroller] A clipping or scrolling ancestor keeps the table's scrollbar from sticking to the bottom of the screen. Use overflow-clip on it instead.",
        elements[blocker],
      );
    }
  }, [state.overflowing, measure]);

  const onProxyScroll = React.useCallback(() => {
    const scroller = scrollerRef.current;
    const proxy = proxyRef.current;
    if (scroller && proxy && scroller.scrollLeft !== proxy.scrollLeft) {
      scroller.scrollLeft = proxy.scrollLeft;
    }
  }, []);

  return (
    <div className="relative w-full" data-table-scroller="">
      <div
        ref={scrollerRef}
        onScroll={measure}
        role={state.overflowing ? "region" : undefined}
        aria-label={state.overflowing ? ariaLabel : undefined}
        tabIndex={state.overflowing ? 0 : undefined}
        className={cn(
          // `relative`: a visually hidden label in a cell is positioned, and would
          // otherwise be placed outside the scroll area and widen the page.
          "relative w-full overflow-x-auto",
          // The sticky copy below is the visible scrollbar.
          state.overflowing &&
            "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          className,
        )}
      >
        {children}
      </div>
      {state.overflowing && (
        <>
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-border",
              state.moreLeft ? "opacity-100" : "opacity-0",
            )}
          />
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-y-0 right-0 w-[3px] bg-border",
              state.moreRight ? "opacity-100" : "opacity-0",
            )}
          />
          <div
            ref={proxyRef}
            onScroll={onProxyScroll}
            aria-hidden="true"
            tabIndex={-1}
            data-table-scrollbar=""
            // shell-sticky-ok: only as high as a scrollbar
            className="sticky bottom-0 z-10 w-full overflow-x-auto overflow-y-hidden border-t border-border bg-card"
          >
            <div ref={proxyTrackRef} className="h-px" />
          </div>
        </>
      )}
    </div>
  );
}
