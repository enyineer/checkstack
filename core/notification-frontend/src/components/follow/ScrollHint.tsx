import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/**
 * A scrolling part of a menu that says when more follows below, with a line over
 * its lower edge that is gone at the end.
 */
export function ScrollHint({ children }: { children: ReactNode }) {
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
          className="pointer-events-none absolute inset-x-0 bottom-0 flex h-5 items-center justify-center gap-1 border-t border-border bg-popover text-xs text-muted-foreground"
        >
          <ChevronDown className="size-3" />
          More below
        </div>
      )}
    </div>
  );
}
