import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn, usePerformance } from "@checkstack/ui";

/**
 * A scrolling part of a menu that shows when more follows below: a fade over
 * its lower edge (a plain line on a slow device), gone at the end.
 */
export function ScrollHint({ children }: { children: ReactNode }) {
  const { isLowPower } = usePerformance();
  const box = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);

  const measure = () => {
    const node = box.current;
    if (node) setMore(node.scrollHeight - node.scrollTop - node.clientHeight > 4);
  };

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    // What is inside grows and shrinks (a detail panel opens, names arrive).
    for (const child of node.children) observer.observe(child);
    return () => observer.disconnect();
  });

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={box} onScroll={measure} className="min-h-0 flex-1 overflow-y-auto">
        {children}
      </div>
      {more && (
        <div
          aria-hidden
          data-testid="more-below"
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0",
            isLowPower ? "h-px bg-border-strong" : "h-8 bg-gradient-to-t from-popover to-transparent",
          )}
        />
      )}
    </div>
  );
}
