import React from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Skeleton,
  cn,
  usePerformance,
} from "@checkstack/ui";
import type { Target } from "@checkstack/healthcheck-browser-common";
import { Crosshair, RefreshCw } from "lucide-react";
import type { PageSnapshot, SnapshotElement, StepScreenshot } from "../logic/browser-run.logic";
import {
  elementAt,
  elementTitle,
  filterElements,
  pickWarning,
  targetFromElement,
  toViewportPoint,
} from "../logic/snapshot-pick.logic";
import { OutlinedScreenshot } from "./OutlinedScreenshot";

export interface SnapshotPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "after step 3: Click button 'Next'". */
  afterLabel: string;
  loading: boolean;
  error?: string;
  snapshot: PageSnapshot | undefined;
  screenshot: StepScreenshot | undefined;
  onRetry: () => void;
  onPick: (target: Target) => void;
}

/**
 * Pick an element by clicking the test screenshot. The run stopped before the
 * step, so the screenshot is the page the step will see; each returned element
 * has a box. The pointer (mouse or touch) hits the smallest element under it,
 * and a searchable list does the same job for a keyboard or a screen reader.
 */
export const SnapshotPicker: React.FC<SnapshotPickerProps> = ({
  open,
  onOpenChange,
  afterLabel,
  loading,
  error,
  snapshot,
  screenshot,
  onRetry,
  onPick,
}) => {
  const { isLowPower } = usePerformance();
  const [hover, setHover] = React.useState<SnapshotElement>();
  const [query, setQuery] = React.useState("");
  const overlayRef = React.useRef<HTMLDivElement>(null);
  const elements = React.useMemo(() => snapshot?.elements ?? [], [snapshot]);
  const visible = React.useMemo(() => filterElements({ elements, query }), [elements, query]);

  const hit = (event: { clientX: number; clientY: number }): SnapshotElement | undefined => {
    const overlay = overlayRef.current;
    if (!overlay || !snapshot) return undefined;
    const point = toViewportPoint({
      clientX: event.clientX,
      clientY: event.clientY,
      rect: overlay.getBoundingClientRect(),
      viewport: snapshot.viewport,
    });
    return elementAt({ elements, point });
  };

  const choose = (element: SnapshotElement) => {
    onPick(targetFromElement({ element }));
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setHover(undefined);
          setQuery("");
        }
        onOpenChange(next);
      }}
    >
      <DialogContent size="xl" data-testid="snapshot-picker">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Crosshair className="h-4 w-4" aria-hidden />
            Pick an element
          </DialogTitle>
          <DialogDescription>
            The page {afterLabel}. {snapshot ? "Click an element on the screenshot, or choose it from the list." : ""}
          </DialogDescription>
        </DialogHeader>
        {loading && (
          <div role="status" className="space-y-2">
            <Skeleton variant="card" />
            <p className="text-sm text-muted-foreground">
              Running the steps before this one in a browser. This can take a few seconds.
            </p>
          </div>
        )}
        {!loading && error && (
          <div className="space-y-2" role="alert">
            <p className="text-sm text-status-down-text">{error}</p>
            <Button variant="secondary" size="sm" onClick={onRetry}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Try again
            </Button>
          </div>
        )}
        {!loading && !error && snapshot && screenshot && (
          <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-2">
              <OutlinedScreenshot
                src={screenshot.src}
                alt={`Screenshot of ${snapshot.title || snapshot.url}`}
                viewport={snapshot.viewport}
                outlines={hover ? [{ box: hover.box, tone: "hover" }] : []}
              >
                <div
                  ref={overlayRef}
                  data-testid="picker-surface"
                  // clickable-ok: a pointer-only hit surface over the screenshot; the keyboard and screen reader route is the searchable list beside it
                  className="absolute inset-0 cursor-crosshair touch-manipulation"
                  onPointerMove={(event) => setHover(hit(event))}
                  onPointerLeave={() => setHover(undefined)}
                  onPointerDown={(event) => setHover(hit(event))}
                  onClick={(event) => {
                    const element = hit(event);
                    if (element) choose(element);
                  }}
                />
              </OutlinedScreenshot>
              <p className="min-h-5 text-xs text-muted-foreground" role="status" aria-live="polite">
                {hover ? `${elementTitle({ element: hover })}${pickWarning({ element: hover }) ? ` (${hover.matches} matches)` : ""}` : "Move over the page to see what you would pick."}
              </p>
              {snapshot.dropped ? (
                <p className="text-xs text-muted-foreground">{snapshot.dropped} more elements were left out to keep the list short.</p>
              ) : null}
            </div>
            <div className="min-w-0 space-y-2">
              <label className="text-xs font-medium" htmlFor="picker-search">
                Or find it in the list
              </label>
              <Input
                id="picker-search"
                value={query}
                placeholder="Search by name, label or text"
                onChange={(event) => setQuery(event.target.value)}
              />
              <ul
                aria-label="Elements on the page"
                className="max-h-72 space-y-1 overflow-y-auto rounded-md border border-border bg-card p-1"
              >
                {visible.length === 0 && <li className="p-2 text-sm text-muted-foreground">No element matches your search.</li>}
                {visible.map((element, index) => (
                  <li key={`${index}-${elementTitle({ element })}`}>
                    <button
                      type="button"
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-hover focus-visible:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        hover === element && "bg-hover",
                        !isLowPower && "transition-colors",
                      )}
                      onMouseEnter={() => setHover(element)}
                      onFocus={() => setHover(element)}
                      onClick={() => choose(element)}
                    >
                      <span className="min-w-0 truncate">{elementTitle({ element })}</span>
                      {element.matches > 1 && (
                        <span className="shrink-0 text-xs text-status-degraded-text">{element.matches} match</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
        {!loading && !error && snapshot && !screenshot && (
          <p className="text-sm text-muted-foreground">The run returned the elements but no screenshot. Try again.</p>
        )}
        {!loading && !error && !snapshot && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              The test did not return a page snapshot. The earlier steps may have failed: run the test and fix the
              failing step first.
            </p>
            <Button variant="secondary" size="sm" onClick={onRetry}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Try again
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
