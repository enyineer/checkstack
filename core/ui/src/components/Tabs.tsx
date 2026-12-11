import React, { useEffect, useRef, useState } from "react";
import { cn, focusRing } from "../utils";
import { usePerformance } from "./PerformanceProvider";
import { CountPill } from "./status/CountPill";

/** How long the click-flash ring stays applied before fading back out. */
const FLASH_MS = 250;

export interface TabItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  /** Count shown after the label via `CountPill` ("1/4" in red when there are problems). */
  count?: { problems?: number; total?: number };
  /** `"end"` pins the tab (and every tab after it) to the right, e.g. Settings. */
  align?: "end";
  /**
   * Makes the tab a real link (`<a role="tab">`) so it is deep-linkable and
   * supports open-in-new-tab. A plain left click still calls `onTabChange`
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

export interface TabsProps {
  items: TabItem[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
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
}: {
  scrollLeft: number;
  viewWidth: number;
  itemStart: number;
  itemWidth: number;
}): number {
  if (itemStart < scrollLeft) return itemStart;
  const itemEnd = itemStart + itemWidth;
  if (itemEnd > scrollLeft + viewWidth) return itemEnd - viewWidth;
  return scrollLeft;
}

export const Tabs: React.FC<TabsProps> = ({
  items,
  activeTab,
  onTabChange,
  className = "",
}) => {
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
        tabId === activeTab &&
        document.querySelector(`#${CSS.escape(panelId)}`) !== null;
      if (mounted) element.setAttribute("aria-controls", panelId);
      else element.removeAttribute("aria-controls");
    }
  });

  // Keep the active tab in view inside the scrolling strip. Scrolls the
  // strip itself, never `scrollIntoView` (that would also scroll the page).
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = listRef.current;
    const tab = tabRefs.current.get(activeTab);
    if (!list || !tab) return;
    list.scrollLeft = scrollLeftToReveal({
      scrollLeft: list.scrollLeft,
      viewWidth: list.clientWidth,
      itemStart: tab.offsetLeft - list.offsetLeft,
      itemWidth: tab.offsetWidth,
    });
  }, [activeTab]);

  const selectTab = (tabId: string) => {
    if (!isLowPower) {
      setFlashId(tabId);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setFlashId(null), FLASH_MS);
    }
    onTabChange(tabId);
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
    <div className={`relative ${className}`}>
      {/* One horizontal strip at every width: it scrolls sideways on a
          narrow screen instead of stacking into a vertical list that pushes
          the page down (UX critic M14). The baseline is a separate 1px line
          under the strip, so the strip can scroll without clipping the
          active underline (the positioned tabs paint over the line). */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-border"
      />
      <div
        ref={listRef}
        className="flex gap-4 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="tablist"
        aria-label="Tabs"
      >
        {items.map((item, index) => {
          const isActive = activeTab === item.id;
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
                // Links keep their native mouse behaviour (middle-click etc.).
                if (item.href === undefined) e.preventDefault();
              }}
              onKeyDown={(e) => handleKeyDown(e, index)}
              // Porcelain underline tabs: the active tab is ink 700 with a
              // 2px cobalt underline (cobalt = selection), inactive tabs are
              // muted. No pill, no fill, no shadow.
              className={cn(
                "relative flex shrink-0 items-center justify-start gap-2 whitespace-nowrap border-b-2 px-1 py-2 text-sm transition-colors",
                "[-webkit-tap-highlight-color:transparent]",
                focusRing,
                "focus-visible:ring-offset-0",
                isActive
                  ? "border-link font-bold text-foreground"
                  : "border-transparent font-medium text-muted-foreground hover:text-foreground",
                item.align === "end" && "ml-auto",
                flashId === item.id && "ring-2 ring-ring/40",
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
                />
              )}
            </Tag>
          );
        })}
      </div>
    </div>
  );
};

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
