import React from "react";
import type { ResultEnvelope } from "@checkstack/common";
import {
  Button,
  cn,
  ResultViewer,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  type RenderResultCustomView,
  type ResultPick,
} from "@checkstack/ui";
import { FlaskConical, Info, Maximize2, Minimize2, X } from "lucide-react";
import { describeTestedFrom, dockedPanelMaxHeight, type TestContext } from "./test-panel.logic";
import {
  MIN_DRAWER_PX,
  clampDrawerHeight,
  defaultDrawerHeight,
  heightFromKey,
  heightFromPointer,
  maxDrawerHeight,
} from "./test-drawer.logic";

const NONE = "__none__";
const LOCAL = "__local__";

export interface TestPanelProps {
  context: TestContext;
  onContextChange: (next: TestContext) => void;
  /** Systems to test as (the assigned ones first). */
  systems: ReadonlyArray<{ id: string; name: string }>;
  /** Environments of the picked system. */
  environments: ReadonlyArray<{ id: string; name: string }>;
  satellites: ReadonlyArray<{ id: string; name: string }>;
  result: ResultEnvelope | undefined;
  testedAt: number | undefined;
  /** The draft or context changed since the result. */
  stale: boolean;
  running: boolean;
  error: string | undefined;
  /** Test now is possible (a type is picked and the caller may test). */
  canRun: boolean;
  /** Why Test now is not possible. */
  disabledReason?: string;
  onRun: () => void;
  onPick: (pick: ResultPick) => void;
  /** The sentence the pick popover shows ("Status code is 503"). */
  describePick: (pick: ResultPick) => string;
  /** Feedback after a pick ("Added a rule ..."). */
  pickMessage: string | undefined;
  /** Scroll to the rule the last pick added. */
  onShowRule?: () => void;
  /** What the server reported about running the check ("Check completed"), apart from the rules. */
  serverOutcome?: string;
  /** Rendered in a drawer that has its own "Test" title: no heading of its own. */
  inDrawer?: boolean;
  renderCustomView?: RenderResultCustomView;
}

const HINT_DISMISSED_KEY = "checkstack.healthcheck.testHintDismissed";

function useDismissedHint(): [boolean, () => void] {
  const [dismissed, setDismissed] = React.useState(() => {
    try {
      return globalThis.localStorage?.getItem(HINT_DISMISSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const dismiss = React.useCallback(() => {
    setDismissed(true);
    try {
      globalThis.localStorage?.setItem(HINT_DISMISSED_KEY, "1");
    } catch {
      // Storage unavailable: dismissed for this page only.
    }
  }, []);
  return [dismissed, dismiss];
}

/**
 * The editor's test panel: "Test as [system / environment] on [location]",
 * Test now (Cmd/Ctrl+Enter), and the result in pick mode, where picking a
 * value adds a rule. Docked beside the page on wide screens, a bottom
 * drawer below that (the page decides).
 */
export function TestPanel({
  context,
  onContextChange,
  systems,
  environments,
  satellites,
  result,
  testedAt,
  stale,
  running,
  error,
  canRun,
  disabledReason,
  onRun,
  onPick,
  describePick,
  pickMessage,
  onShowRule,
  serverOutcome,
  inDrawer = false,
  renderCustomView,
}: TestPanelProps): React.ReactElement {
  const [hintDismissed, dismissHint] = useDismissedHint();
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const runButton = (
    <Button
      onClick={onRun}
      disabled={!canRun || running}
      title={disabledReason ?? "Ctrl or Cmd + Enter. Nothing is saved."}
      className={inDrawer ? "h-8" : undefined}
    >
      <FlaskConical className="mr-2 h-4 w-4" aria-hidden />
      {running ? "Testing..." : "Test now"}
    </Button>
  );
  return (
    <div className={cn("flex h-full min-h-0 flex-col", inDrawer ? "gap-2" : "gap-3")}>
      <div className="shrink-0 space-y-2">
        {!inDrawer && <h2 className="text-sm font-semibold">Test</h2>}
        <div className={cn("grid grid-cols-1 gap-2", inDrawer && "sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-center")}>
          <Select
            value={context.systemId ?? NONE}
            onValueChange={(value) =>
              onContextChange(value === NONE ? { satelliteId: context.satelliteId } : { systemId: value, satelliteId: context.satelliteId })
            }
          >
            <SelectTrigger aria-label="Test as system" className="h-8 text-sm">
              <SelectValue placeholder="No system" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>No system</SelectItem>
              {systems.map((system) => (
                <SelectItem key={system.id} value={system.id}>
                  {system.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={context.environmentId ?? NONE}
            disabled={!context.systemId || environments.length === 0}
            onValueChange={(value) => {
              const { environmentId: _previous, ...rest } = context;
              onContextChange(value === NONE ? rest : { ...rest, environmentId: value });
            }}
          >
            <SelectTrigger aria-label="Test as environment" className="h-8 text-sm">
              <SelectValue placeholder="No environment" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>No environment</SelectItem>
              {environments.map((environment) => (
                <SelectItem key={environment.id} value={environment.id}>
                  {environment.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={context.satelliteId ?? LOCAL}
            onValueChange={(value) => {
              const { satelliteId: _previous, ...rest } = context;
              onContextChange(value === LOCAL ? rest : { ...rest, satelliteId: value });
            }}
          >
            <SelectTrigger aria-label="Test from location" className="h-8 text-sm">
              <SelectValue placeholder="Local" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={LOCAL}>Local</SelectItem>
              {satellites.map((satellite) => (
                <SelectItem key={satellite.id} value={satellite.id}>
                  {satellite.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {inDrawer && runButton}
        </div>
        {!inDrawer && (
          <div className="flex flex-wrap items-center gap-2">
            {runButton}
            <span className="text-xs text-muted-foreground">Ctrl or Cmd + Enter. Nothing is saved.</span>
          </div>
        )}
        {!canRun && disabledReason && <p className="text-xs text-muted-foreground">{disabledReason}</p>}
      </div>

      {result && testedAt !== undefined && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {serverOutcome && <span className="font-medium text-foreground">{serverOutcome}</span>}
          <span>{describeTestedFrom({ result, testedAt, now })}</span>
          {stale && (
            <span className="rounded-sm border border-border bg-card px-1.5 py-0.5 text-warning">
              Out of date: test again
            </span>
          )}
        </div>
      )}
      {/* ONE reserved line for the pick hint and a pick's feedback: the
          feedback replaces the hint, so it never shifts the result below and
          the two never take two lines of the room the result needs at laptop
          heights (UX re-check H4). */}
      {result && (
        <div className="flex min-h-5 shrink-0 items-center gap-1.5 text-xs text-muted-foreground" role="status">
          {pickMessage ? (
            <>
              <span className="min-w-0 truncate">{pickMessage}</span>
              {onShowRule && (
                <button
                  type="button"
                  className="shrink-0 font-medium text-primary underline-offset-2 hover:underline"
                  onClick={onShowRule}
                >
                  Show rule
                </button>
              )}
            </>
          ) : hintDismissed ? undefined : (
            <>
              <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 truncate" title="Rules are graded live against this sample. It is a hint, not a schema: later runs can return other values.">
                Pick a value to add a rule. Rules are graded live against this sample.
              </span>
              <button
                type="button"
                className="shrink-0 rounded-sm p-0.5 hover:bg-hover"
                aria-label="Dismiss hint"
                onClick={dismissHint}
              >
                <X className="h-3 w-3" aria-hidden />
              </button>
            </>
          )}
        </div>
      )}
      {error && (
        <p className="text-sm text-status-down-text" role="alert">
          {error}
        </p>
      )}
      {running && !result && <Skeleton variant="card" />}
      {!result && !running && !error && (
        <p className="rounded-md border border-dashed border-border bg-card p-4 text-sm text-muted-foreground">
          Run a test to see what the check returns. Pick values in the result to turn them into rules.
        </p>
      )}
      {result && (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ResultViewer
            result={result}
            mode="pick"
            onPick={onPick}
            onRunAgain={canRun ? onRun : undefined}
            running={running}
            density="compact"
            describePick={describePick}
            {...(renderCustomView ? { renderCustomView } : {})}
          />
        </div>
      )}
    </div>
  );
}

const DOCK_QUERY = "(min-width: 1536px)";

/**
 * Whether the test panel docks beside the page (>= 1536px wide). Narrower,
 * a docked panel left the editor column too cramped for rules and code, so
 * it becomes a bottom drawer.
 */
export function useDockedTestPanel(): boolean {
  return React.useSyncExternalStore(
    (onChange) => {
      if (globalThis.window === undefined || !globalThis.matchMedia) return () => {};
      const query = globalThis.matchMedia(DOCK_QUERY);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => (globalThis.window !== undefined && globalThis.matchMedia ? globalThis.matchMedia(DOCK_QUERY).matches : true),
    () => true,
  );
}

function scrollParentOf(element: HTMLElement): HTMLElement | undefined {
  let parent = element.parentElement;
  while (parent) {
    const { overflowY } = getComputedStyle(parent);
    if (overflowY === "auto" || overflowY === "scroll") return parent;
    parent = parent.parentElement;
  }
  return undefined;
}

const STICKY_TOP_PX = 16;
const BOTTOM_GAP_PX = 16;

/**
 * The docked Test panel: sticky beside the page, capped to the visible
 * height of the scrolling container so a long result scrolls inside the
 * panel instead of being clipped below the screen.
 */
export function DockedTestPanel({ children }: { children: React.ReactNode }): React.ReactElement {
  const ref = React.useRef<HTMLElement>(null);
  const [maxHeight, setMaxHeight] = React.useState<number>();
  React.useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const parent = scrollParentOf(element);
    const measure = () => {
      const scrollParentHeight = parent ? parent.clientHeight : globalThis.innerHeight;
      setMaxHeight(dockedPanelMaxHeight({ scrollParentHeight, stickyTop: STICKY_TOP_PX, bottomGap: BOTTOM_GAP_PX }));
    };
    measure();
    if (!parent || typeof ResizeObserver === "undefined") {
      globalThis.addEventListener("resize", measure);
      return () => globalThis.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);
  return (
    <aside
      ref={ref}
      aria-label="Test"
      style={maxHeight === undefined ? undefined : { maxHeight }}
      className="sticky top-4 hidden w-[28rem] shrink-0 flex-col self-start overflow-hidden rounded-lg border border-border bg-card p-4 2xl:flex"
    >
      {children}
    </aside>
  );
}

/**
 * Whether a code editor (Monaco) has focus. While one does, the page gives
 * the code the full column: the docked test panel steps aside. Blur is
 * debounced so the editor's own popups (suggestions) do not flicker it.
 */
export function useCodeEditorFocused(): boolean {
  const [focused, setFocused] = React.useState(false);
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const active = document.activeElement;
        setFocused(active instanceof Element && active.closest(".monaco-editor") !== null);
      }, 150);
    };
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, []);
  return focused;
}

/**
 * The open test drawer's height (px): resizable, 40% of the viewport by
 * default, with a maximise toggle. The page reserves the same height below its
 * content and lifts its save footer above it.
 */
export function useTestDrawerSize(): {
  height: number;
  maximised: boolean;
  setHeight: (height: number) => void;
  toggleMaximised: () => void;
  viewportHeight: number;
} {
  const viewportHeight = React.useSyncExternalStore(
    (onChange) => {
      if (globalThis.window === undefined) return () => {};
      globalThis.addEventListener("resize", onChange);
      return () => globalThis.removeEventListener("resize", onChange);
    },
    () => (globalThis.window === undefined ? 900 : globalThis.innerHeight),
    () => 900,
  );
  const [requested, setRequested] = React.useState<number>();
  const [maximised, setMaximised] = React.useState(false);
  const height = maximised
    ? maxDrawerHeight({ viewportHeight })
    : requested === undefined
      ? defaultDrawerHeight({ viewportHeight })
      : clampDrawerHeight({ requested, viewportHeight });
  const setHeight = React.useCallback((next: number) => {
    setMaximised(false);
    setRequested(next);
  }, []);
  const toggleMaximised = React.useCallback(() => setMaximised((value) => !value), []);
  return { height, maximised, setHeight, toggleMaximised, viewportHeight };
}

/** Pointer-move handler of the drawer's resize handle. */
function makeDrawerDragHandler({
  setHeight,
  viewportHeight,
}: {
  setHeight: (height: number) => void;
  viewportHeight: number;
}): (event: PointerEvent) => void {
  return (event) => setHeight(heightFromPointer({ pointerY: event.clientY, viewportHeight }));
}

/**
 * The test panel below 1536px: a NON-modal drawer along the bottom, so the
 * editor stays usable and a picked rule can be seen landing. Its toggle
 * lives in the sticky save footer. Drag (or arrow-key) its top edge to
 * resize it; maximise it to read a long result.
 */
export function TestDrawer({
  open,
  onClose,
  size,
  children,
}: {
  open: boolean;
  onClose: () => void;
  size: ReturnType<typeof useTestDrawerSize>;
  children: React.ReactNode;
}): React.ReactElement | null {
  const { height, maximised, setHeight, toggleMaximised, viewportHeight } = size;
  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const move = makeDrawerDragHandler({ setHeight, viewportHeight });
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  };
  if (!open) return null;
  return (
    <section
      aria-label="Test"
      style={{ height }}
      className="fixed inset-x-0 bottom-0 z-30 flex flex-col border-t border-border bg-card px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
    >
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize the test panel"
        aria-valuemin={MIN_DRAWER_PX}
        aria-valuemax={maxDrawerHeight({ viewportHeight })}
        aria-valuenow={height}
        tabIndex={0}
        onPointerDown={startDrag}
        onKeyDown={(event) => {
          const next = heightFromKey({ key: event.key, height, viewportHeight });
          if (next === undefined) return;
          event.preventDefault();
          setHeight(next);
        }}
        className="group -mx-4 flex h-3 shrink-0 cursor-row-resize items-center justify-center focus-visible:outline-none"
      >
        <span className="h-1 w-10 rounded bg-border group-hover:bg-muted-foreground group-focus-visible:bg-ring" aria-hidden />
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2 pb-2">
        <h2 className="text-sm font-semibold">Test</h2>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            aria-label={maximised ? "Restore the test panel size" : "Maximise the test panel"}
            aria-pressed={maximised}
            onClick={toggleMaximised}
          >
            {maximised ? <Minimize2 className="h-4 w-4" aria-hidden /> : <Maximize2 className="h-4 w-4" aria-hidden />}
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Close the test panel" onClick={onClose}>
            <X className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}
