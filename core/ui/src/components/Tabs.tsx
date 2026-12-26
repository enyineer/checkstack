import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn, focusRing, touchTarget } from "../utils";
import { usePerformance } from "./PerformanceProvider";
import { CountPill } from "./status/CountPill";

/** How long the click-flash ring stays applied before fading back out. */
const FLASH_MS = 250;

export interface TabItem<TId extends string = string> {
  id: TId;
  label: string;
  icon?: React.ReactNode;
  /**
   * Count shown after the label via `CountPill` ("1 failing" in red when there
   * are problems). `problemWord` is another word for them: "54 errors".
   * `totalNoun` explains a plain total ("lines").
   */
  count?: { problems?: number; total?: number; problemWord?: string; totalNoun?: string };
  /** `"end"` pins the tab (and every tab after it) to the right, e.g. Settings. */
  align?: "end";
  /**
   * Makes the tab a real link (`<a role="tab">`) so it is deep-linkable and
   * supports open-in-new-tab. A plain left click still calls `onValueChange`
   * (with the default navigation suppressed) so the host can route client-side;
   * modified clicks fall through to the browser.
   */
  href?: string;
}

/** True for a plain primary-button click with no modifier keys. */
function isPlainLeftClick(event: {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

export interface TabsProps<TId extends string = string> {
  items: readonly TabItem<TId>[];
  /** Id of the open tab. */
  value: TId;
  onValueChange: (tabId: TId) => void;
  className?: string;
}

/**
 * The scroll offset that brings an item fully into a horizontally scrolling
 * view, moving as little as possible. Pure.
 */
export function scrollLeftToReveal({
  scrollLeft,
  viewWidth,
  itemStart,
  itemWidth,
  padding = 0,
}: {
  scrollLeft: number;
  viewWidth: number;
  itemStart: number;
  itemWidth: number;
  /** Breathing room kept between the item and the view edge it is moved to. */
  padding?: number;
}): number {
  if (itemStart - padding < scrollLeft) return Math.max(0, itemStart - padding);
  const itemEnd = itemStart + itemWidth + padding;
  if (itemEnd > scrollLeft + viewWidth) return itemEnd - viewWidth;
  return scrollLeft;
}

/**
 * Which ends of a horizontally scrolling strip have hidden content. A 1px
 * tolerance absorbs sub-pixel layout rounding. Pure.
 */
export function scrollEdges({
  scrollLeft,
  scrollWidth,
  clientWidth,
}: {
  scrollLeft: number;
  scrollWidth: number;
  clientWidth: number;
}): { start: boolean; end: boolean } {
  return {
    start: scrollLeft > 1,
    end: scrollLeft + clientWidth < scrollWidth - 1,
  };
}

/**
 * The horizontal scroll a mouse wheel turn should apply to the strip, or
 * `undefined` to leave the event to the page: a trackpad's own sideways swipe
 * already scrolls the strip, and a vertical turn only scrolls it while there
 * is room in that direction (so the page scrolls once the strip hits its end).
 * Pure.
 */
export function wheelToStripScroll({
  deltaX,
  deltaY,
  edges,
}: {
  deltaX: number;
  deltaY: number;
  edges: { start: boolean; end: boolean };
}): number | undefined {
  if (Math.abs(deltaX) >= Math.abs(deltaY) || deltaY === 0) return undefined;
  if (deltaY > 0 ? !edges.end : !edges.start) return undefined;
  return deltaY;
}

/** How far one press of a strip chevron moves: most of the visible width. */
const STRIP_PAGE_FRACTION = 0.8;

export function Tabs<TId extends string = string>({
  items,
  value,
  onValueChange,
  className = "",
}: TabsProps<TId>): React.ReactElement {
  const tabRefs = useRef<Map<string, HTMLElement>>(new Map());
  const { isLowPower } = usePerformance();

  // Deliberate activation feedback: a short-lived ring on the tab that was
  // actually activated (click completed / keyboard-selected). Mouse-down focus
  // is suppressed below, so this state - not a browser focus heuristic - is
  // the ONLY thing that flashes; Safari used to flash its focus ring already
  // on press, before the click had committed.
  const [flashId, setFlashId] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (flashTimer.current) clearTimeout(flashTimer.current);
    },
    [],
  );

  // `aria-controls` must reference an element that exists. Hosts that use the
  // tabs as plain navigation or a filter bar render no `TabPanel`, so the
  // active tab only advertises its panel once that panel is actually mounted.
  // Written to the DOM (not React state) because the panel is a sibling this
  // component cannot see; runs after every commit so a late-mounting panel is
  // picked up on the next render.
  useEffect(() => {
    for (const [tabId, element] of tabRefs.current) {
      const panelId = `tabpanel-${tabId}`;
      const mounted =
        tabId === value &&
        document.querySelector(`#${CSS.escape(panelId)}`) !== null;
      if (mounted) element.setAttribute("aria-controls", panelId);
      else element.removeAttribute("aria-controls");
    }
  });

  // Keep the active tab in view inside the scrolling strip. Scrolls the
  // strip itself, never `scrollIntoView` (that would also scroll the page).
  const listRef = useRef<HTMLDivElement>(null);
  // The overflow chevrons are flex siblings: when they first appear (after the
  // first measurement) the strip gets narrower, so a reveal computed before
  // that leaves the active tab clipped at the new edge. Re-reveal when the
  // strip starts/stops overflowing, but not on every scroll.
  const [overflowing, setOverflowing] = useState(false);
  useEffect(() => {
    const list = listRef.current;
    const tab = tabRefs.current.get(value);
    if (!list || !tab) return;
    list.scrollLeft = scrollLeftToReveal({
      scrollLeft: list.scrollLeft,
      viewWidth: list.clientWidth,
      itemStart: tab.offsetLeft - list.offsetLeft,
      itemWidth: tab.offsetWidth,
      // Room for the chevron that this scroll itself brings up (44 px for a finger).
      padding: 52,
    });
  }, [value, overflowing]);

  // Overflow: chevrons at a hidden end, and a vertical wheel scrolls the strip
  // sideways (the scrollbar is hidden, so a mouse had no way to reach the
  // tabs past the edge).
  const [edges, setEdges] = useState({ start: false, end: false });
  const updateEdges = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const next = scrollEdges({
      scrollLeft: list.scrollLeft,
      scrollWidth: list.scrollWidth,
      clientWidth: list.clientWidth,
    });
    setEdges((previous) =>
      previous.start === next.start && previous.end === next.end ? previous : next,
    );
  }, []);
  useEffect(() => {
    setOverflowing(edges.start || edges.end);
  }, [edges.start, edges.end]);
  // Everything that sets the width of the strip's content. A label or a count
  // that arrives later ("Runs" -> "Runs 128") widens the content while the
  // strip itself keeps its size, so the tabs are watched too, not only the strip.
  const contentKey = JSON.stringify(
    items.map(({ id, label, count }) => [id, label, count?.problems, count?.total, count?.problemWord]),
  );
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    updateEdges();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(updateEdges);
    observer?.observe(list);
    for (const tab of list.children) observer?.observe(tab);
    // A non-passive listener: `preventDefault` keeps the page from also
    // scrolling while the wheel moves the strip.
    const onWheel = (event: WheelEvent) => {
      const delta = wheelToStripScroll({
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        edges: scrollEdges({
          scrollLeft: list.scrollLeft,
          scrollWidth: list.scrollWidth,
          clientWidth: list.clientWidth,
        }),
      });
      if (delta === undefined) return;
      event.preventDefault();
      list.scrollLeft += delta;
    };
    list.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer?.disconnect();
      list.removeEventListener("wheel", onWheel);
    };
  }, [updateEdges, contentKey]);
  const scrollStrip = (direction: -1 | 1) => {
    const list = listRef.current;
    if (!list) return;
    list.scrollBy({
      left: direction * list.clientWidth * STRIP_PAGE_FRACTION,
      behavior: isLowPower ? "auto" : "smooth",
    });
  };

  const selectTab = (tabId: TId) => {
    if (!isLowPower) {
      setFlashId(tabId);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setFlashId(null), FLASH_MS);
    }
    onValueChange(tabId);
  };

  const handleKeyDown = (event: React.KeyboardEvent, currentIndex: number) => {
    let newIndex = currentIndex;

    switch (event.key) {
      case "ArrowLeft": {
        newIndex = currentIndex > 0 ? currentIndex - 1 : items.length - 1;
        event.preventDefault();
        break;
      }
      case "ArrowRight": {
        newIndex = currentIndex < items.length - 1 ? currentIndex + 1 : 0;
        event.preventDefault();
        break;
      }
      case "Home": {
        newIndex = 0;
        event.preventDefault();
        break;
      }
      case "End": {
        newIndex = items.length - 1;
        event.preventDefault();
        break;
      }
      default: {
        // No action needed for other keys
        break;
      }
    }

    if (newIndex !== currentIndex) {
      selectTab(items[newIndex].id);
      tabRefs.current.get(items[newIndex].id)?.focus();
    }
  };

  return (
    <div className={cn("relative flex min-w-0 items-stretch", className)}>
      {/* One horizontal strip at every width: it scrolls sideways on a
          narrow screen instead of stacking into a vertical list that pushes
          the page down (UX critic M14). The baseline is a separate 1px line
          under the strip, so the strip can scroll without clipping the
          active underline (the positioned tabs paint over the line). */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-border"
      />
      {edges.start && (
        <StripScrollButton direction={-1} onClick={() => scrollStrip(-1)} />
      )}
      <div
        ref={listRef}
        onScroll={updateEdges}
        className="flex min-w-0 flex-1 gap-4 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="tablist"
        aria-label="Tabs"
      >
        {items.map((item, index) => {
          const isActive = value === item.id;
          const Tag = item.href === undefined ? "button" : "a";
          return (
            <Tag
              key={item.id}
              {...(item.href === undefined
                ? { type: "button" as const }
                : { href: item.href })}
              ref={(el: HTMLElement | null) => {
                if (el) {
                  tabRefs.current.set(item.id, el);
                } else {
                  tabRefs.current.delete(item.id);
                }
              }}
              onClick={(event: React.MouseEvent) => {
                if (item.href !== undefined) {
                  // Let the browser handle modified clicks (new tab/window).
                  if (!isPlainLeftClick(event)) return;
                  event.preventDefault();
                }
                selectTab(item.id);
                // Mouse-down focus is prevented below; restore focus here so
                // arrow-key navigation continues from the clicked tab.
                tabRefs.current.get(item.id)?.focus({ preventScroll: true });
              }}
              // Suppress mouse-driven focus: Safari applies (and flashes) the
              // focus ring already on press, before the click commits. The
              // deliberate flash in `selectTab` replaces it, and keyboard
              // focus (focus-visible) is unaffected.
              onMouseDown={(e: React.MouseEvent) => {
                // Links keep their native mouse behavior (middle-click etc.).
                if (item.href === undefined) e.preventDefault();
              }}
              onKeyDown={(e) => handleKeyDown(e, index)}
              // Porcelain underline tabs: the active tab is ink 700 with a
              // 2px cobalt underline (cobalt = selection), inactive tabs are
              // muted. No pill, no fill, no shadow. The weight is the SAME in
              // both states: a bold active tab is wider, so the strip would
              // shift as you switch (selection-stable-size.test.tsx).
              className={cn(
                "relative flex shrink-0 items-center justify-start gap-2 whitespace-nowrap border-b-2 px-1 py-2 text-sm font-medium transition-colors",
                "[-webkit-tap-highlight-color:transparent]",
                focusRing,
                // Inside the tab: the strip scrolls, so it would cut off a ring around it.
                "focus-visible:ring-inset focus-visible:ring-offset-0",
                touchTarget,
                isActive
                  ? "border-link text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
                item.align === "end" && "ml-auto",
                flashId === item.id && "ring-2 ring-inset ring-ring/40",
              )}
              role="tab"
              id={`tab-${item.id}`}
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
            >
              {item.icon && (
                // transition-TRANSFORM only: with `transition-all`, the span
                // re-transitions the color it INHERITS from the button (which
                // is itself mid-transition), so the icon visibly lags the
                // label - most noticeably in Safari. The transform (active
                // scale) is the only property this span animates itself.
                <span className="transition-transform duration-200">
                  {item.icon}
                </span>
              )}
              <span>{item.label}</span>
              {item.count && (
                <CountPill
                  problems={item.count.problems}
                  total={item.count.total}
                  problemWord={item.count.problemWord}
                  totalNoun={item.count.totalNoun}
                />
              )}
            </Tag>
          );
        })}
      </div>
      {edges.end && (
        <StripScrollButton direction={1} onClick={() => scrollStrip(1)} />
      )}
    </div>
  );
};

/**
 * A chevron at a hidden end of the tab strip. Outside the tab list (it is not
 * a tab) and out of the tab order: the arrow keys already move between tabs.
 */
const StripScrollButton: React.FC<{ direction: -1 | 1; onClick: () => void }> = ({
  direction,
  onClick,
}) => (
  <button
    type="button"
    tabIndex={-1}
    onClick={onClick}
    aria-label={direction < 0 ? "Scroll tabs left" : "Scroll tabs right"}
    className={cn(
      "relative z-10 flex shrink-0 items-center px-1 text-muted-foreground hover:text-foreground",
      touchTarget,
      "justify-center",
      direction < 0 ? "border-r border-border" : "border-l border-border",
    )}
  >
    {direction < 0 ? (
      <ChevronLeft className="size-4" aria-hidden="true" />
    ) : (
      <ChevronRight className="size-4" aria-hidden="true" />
    )}
  </button>
);

export interface TabPanelProps {
  id: string;
  activeTab: string;
  children: React.ReactNode;
  className?: string;
}

export const TabPanel: React.FC<TabPanelProps> = ({
  id,
  activeTab,
  children,
  className = "",
}) => {
  const isActive = activeTab === id;
  const { isLowPower } = usePerformance();

  return isActive ? (
    <div
      id={`tabpanel-${id}`}
      role="tabpanel"
      aria-labelledby={`tab-${id}`}
      className={cn(
        !isLowPower && "animate-in fade-in-0 duration-200",
        className,
      )}
    >
      {children}
    </div>
  ) : (
    <></>
  );
};
