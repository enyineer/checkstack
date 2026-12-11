import React from "react";
import type { ResultEnvelope } from "@checkstack/common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  Button,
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
import { FlaskConical, Info } from "lucide-react";
import { describeTestedFrom, dockedPanelMaxHeight, type TestContext } from "./test-panel.logic";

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
  renderCustomView?: RenderResultCustomView;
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
  renderCustomView,
}: TestPanelProps): React.ReactElement {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="space-y-2">
        <h2 className="text-sm font-semibold">Test</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3">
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
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={onRun} disabled={!canRun || running} title={disabledReason}>
            <FlaskConical className="mr-2 h-4 w-4" aria-hidden />
            {running ? "Testing..." : "Test now"}
          </Button>
          <span className="text-xs text-muted-foreground">Ctrl or Cmd + Enter. Nothing is saved.</span>
        </div>
        {!canRun && disabledReason && <p className="text-xs text-muted-foreground">{disabledReason}</p>}
      </div>

      {result && testedAt !== undefined && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{describeTestedFrom({ result, testedAt, now })}</span>
          {stale && (
            <span className="rounded-sm border border-border bg-card px-1.5 py-0.5 text-warning">
              Out of date: test again
            </span>
          )}
        </div>
      )}
      {result && (
        <Alert variant="info">
          <Info className="h-4 w-4" aria-hidden />
          <AlertContent>
            <AlertDescription>
              This sample is a hint, not a schema: later runs can return other values. Pick a value to add a rule.
            </AlertDescription>
          </AlertContent>
        </Alert>
      )}
      {pickMessage && (
        <p className="text-xs text-muted-foreground" role="status">
          {pickMessage}
        </p>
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

const DOCK_QUERY = "(min-width: 1280px)";

/** Whether the test panel docks beside the page (>= 1280px wide). */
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
      className="sticky top-4 hidden w-[28rem] shrink-0 flex-col self-start overflow-hidden rounded-lg border border-border bg-card p-4 xl:flex"
    >
      {children}
    </aside>
  );
}
