import { createRegisteredContext } from "../../utils/registered-context";
import React from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ChevronRight, X } from "lucide-react";
import { Button } from "../Button";
import { cn, focusRing, touchTarget } from "../../utils";
import { usePerformance } from "../PerformanceProvider";
import { useMediaQuery } from "./useMediaQuery";
import {
  PANEL_DEFAULT_WIDTH,
  PANEL_MIN_WIDTH,
  SHEET_DEFAULT_SNAP,
  SHEET_SNAP_POINTS,
  closeFromDepth,
  dragResize,
  keyboardResize,
  keyboardSnap,
  loadPanelWidth,
  maxPanelWidth,
  nearestSnapIndex,
  openAtDepth,
  pruneMissing,
  savePanelWidth,
  type PanelFrame,
} from "./step-panel.logic";

/**
 * The step panel: selecting a row of a step editor (an automation action, a
 * health-check step, ...) opens its editor in a panel docked to the right of
 * the list (desktop, `lg` and up) or in a bottom sheet (small screens). The
 * list stays visible and scrollable; the open row is highlighted.
 *
 * How the content gets there: each row keeps rendering its own editor body
 * (with its own value, onChange and scope), but PORTALS it into the panel's
 * frame for its depth. So the body keeps every React context of the row, and
 * the panel owns only layout. A composite action's children are rows inside
 * the body shown at depth 1; opening one portals its body into frame 2 and
 * the panel shows the deepest frame with a breadcrumb back (drill-down, never
 * stacked overlays). Shallower frames stay mounted but hidden, so the rows
 * that own the deeper bodies stay alive.
 *
 * State is in memory only (no route). Width is remembered in localStorage.
 */

interface Crumb {
  itemId: string;
  title: string;
  description?: string;
  /** Where the item sits in its parent ("Branch 2"), shown before it. */
  via?: string;
}

interface StepPanelContextValue {
  stack: readonly PanelFrame[];
  open: (args: { depth: number; frame: PanelFrame }) => void;
  close: (args: { depth: number }) => void;
  frameNode: (depth: number) => HTMLElement | undefined;
  setFrameNode: (depth: number, node: HTMLElement | null) => void;
  crumbs: Readonly<Record<number, Crumb>>;
  setCrumb: (depth: number, crumb: Crumb) => void;
  registerItem: (itemId: string) => () => void;
}

const StepPanelContext = createRegisteredContext<StepPanelContextValue | null>(
  "ui.StepPanelContext",
  null,
);

/** Depth of the rows rendered here: 0 in the automation, N inside frame N-1. */
const StepPanelDepthContext = createRegisteredContext(
  "ui.StepPanelDepthContext",
  0,
);

/** Focus the header button of the row a frame was opened from. */
function focusRow(rowId: string): void {
  if (typeof document === "undefined") return;
  const escaped =
    typeof CSS !== "undefined" && typeof CSS.escape === "function"
      ? CSS.escape(rowId)
      : rowId.replaceAll('"', String.raw`\"`);
  const row = document.querySelector(`[data-action-id="${escaped}"]`);
  const button = [...(row?.querySelectorAll("button") ?? [])].find(
    (candidate) =>
      !("stepDragHandle" in candidate.dataset) &&
      !("stepMove" in candidate.dataset),
  );
  button?.focus();
}

export const StepPanelProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [stack, setStack] = React.useState<PanelFrame[]>([]);
  const [frames, setFrames] = React.useState<Record<number, HTMLElement>>({});
  const [crumbs, setCrumbs] = React.useState<Record<number, Crumb>>({});
  const mounted = React.useRef(new Map<string, number>());
  const stackRef = React.useRef(stack);
  stackRef.current = stack;

  const open = React.useCallback(
    ({ depth, frame }: { depth: number; frame: PanelFrame }) =>
      setStack((current) => openAtDepth({ stack: current, depth, frame })),
    [],
  );

  const close = React.useCallback(({ depth }: { depth: number }) => {
    const returnTo = stackRef.current[depth];
    setStack((current) => closeFromDepth({ stack: current, depth }));
    if (returnTo) {
      // After the frame unmounts, give focus back to the row that opened it.
      requestAnimationFrame(() => focusRow(returnTo.rowId));
    }
  }, []);

  const setFrameNode = React.useCallback(
    (depth: number, node: HTMLElement | null) =>
      setFrames((current) => {
        if (node && current[depth] === node) return current;
        if (!node && current[depth] === undefined) return current;
        const next = { ...current };
        if (node) next[depth] = node;
        else delete next[depth];
        return next;
      }),
    [],
  );

  const setCrumb = React.useCallback(
    (depth: number, crumb: Crumb) =>
      setCrumbs((current) => {
        const existing = current[depth];
        if (
          existing &&
          existing.itemId === crumb.itemId &&
          existing.title === crumb.title &&
          existing.description === crumb.description &&
          existing.via === crumb.via
        ) {
          return current;
        }
        return { ...current, [depth]: crumb };
      }),
    [],
  );

  const registerItem = React.useCallback((itemId: string) => {
    const counts = mounted.current;
    counts.set(itemId, (counts.get(itemId) ?? 0) + 1);
    return () => {
      const left = (counts.get(itemId) ?? 1) - 1;
      if (left <= 0) counts.delete(itemId);
      else counts.set(itemId, left);
      // Deferred: a StrictMode remount or a keyed move re-registers first.
      setTimeout(() => {
        setStack((current) => {
          const next = pruneMissing({
            stack: current,
            isMounted: (id) => (counts.get(id) ?? 0) > 0,
          });
          return next.length === current.length ? current : next;
        });
      }, 0);
    };
  }, []);

  const value = React.useMemo<StepPanelContextValue>(
    () => ({
      stack,
      open,
      close,
      frameNode: (depth) => frames[depth],
      setFrameNode,
      crumbs,
      setCrumb,
      registerItem,
    }),
    [stack, open, close, frames, setFrameNode, crumbs, setCrumb, registerItem],
  );

  return <StepPanelContext.Provider value={value}>{children}</StepPanelContext.Provider>;
};

function useStepPanelContext(): StepPanelContextValue {
  const context = React.useContext(StepPanelContext);
  if (!context) {
    throw new Error("Step panel hooks must be used inside <StepPanelProvider>");
  }
  return context;
}

export interface StepPanelItem {
  itemId: string;
  depth: number;
  /** This row's editor is open (at any level, including behind a child). */
  selected: boolean;
  /** Open this row's editor (replaces whatever was open at this level). */
  open: () => void;
  /** Close this row's editor (and anything opened from it). */
  close: () => void;
}

/**
 * Open an item at the depth of the calling component (used right after adding
 * a row, so its editor opens like Home Assistant does). The row may mount a
 * moment later; its body appears as soon as it does.
 */
export function useOpenStepHere(): (frame: PanelFrame) => void {
  const { open } = useStepPanelContext();
  const depth = React.useContext(StepPanelDepthContext);
  return React.useCallback((frame) => open({ depth, frame }), [open, depth]);
}

/** Class added to a row whose editor is open. */
export const STEP_SELECTED_CLASS = "border-primary ring-2 ring-primary/40";

/**
 * Wire a row to the panel. `itemId` must be unique in the editor; `rowId` is
 * the row's `ActionCard` id (`data-action-id`), used to return focus.
 */
export function useStepPanelItem({
  itemId,
  rowId,
}: {
  itemId: string;
  rowId: string;
}): StepPanelItem {
  const context = useStepPanelContext();
  const depth = React.useContext(StepPanelDepthContext);
  const { registerItem, open, close } = context;

  React.useEffect(() => registerItem(itemId), [registerItem, itemId]);

  const selected = context.stack[depth]?.itemId === itemId;
  return {
    itemId,
    depth,
    selected,
    open: React.useCallback(
      () => open({ depth, frame: { itemId, rowId } }),
      [open, depth, itemId, rowId],
    ),
    close: React.useCallback(() => {
      if (selected) close({ depth });
    }, [close, depth, selected]),
  };
}

/**
 * Renders a row's editor body into the panel while the row is selected.
 * Clicks inside are stopped so they never reach a row behind them.
 */
export const StepPanelPortal: React.FC<{
  item: StepPanelItem;
  title: string;
  description?: string;
  via?: string;
  children: React.ReactNode;
}> = ({ item, title, description, via, children }) => {
  const context = useStepPanelContext();
  const { setCrumb } = context;
  const { selected, depth, itemId } = item;

  // Publishes this level's title to the panel header (not a form seed).
  // eslint-disable-next-line checkstack/no-state-seed-in-effect -- pushes the crumb up to the provider; nothing local is re-seeded
  React.useEffect(() => {
    if (selected) setCrumb(depth, { itemId, title, description, via });
  }, [selected, setCrumb, depth, itemId, title, description, via]);

  const node = selected ? context.frameNode(depth) : undefined;
  if (!node) return null;
  return createPortal(
    <StepPanelDepthContext.Provider value={depth + 1}>
      {/* clickable-ok: stop-propagation wrapper (keeps panel clicks from reaching the canvas); it adds no action of its own */}
      <div
        className="space-y-4"
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </div>
    </StepPanelDepthContext.Provider>,
    node,
  );
}

/** `(min-width: 1024px)` - Tailwind's `lg`, where the panel docks. */
const DOCKED_QUERY = "(min-width: 1024px)";

function useIsDocked(): boolean {
  return useMediaQuery({ query: DOCKED_QUERY });
}

function viewportWidth(): number {
  return typeof globalThis.innerWidth === "number" ? globalThis.innerWidth : 1440;
}

function widthStorage(): Storage | undefined {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    // Storage blocked (privacy mode): the width is just not remembered.
  }
  return undefined;
}

/** Whether any editor is open, for layouts that make room for the panel. */
export function useStepPanelOpen(): boolean {
  return useStepPanelContext().stack.length > 0;
}

/**
 * Lays out the automation with the panel beside it (docked) or above the
 * page bottom (sheet). Put the whole editor area inside.
 */
export const StepPanelLayout: React.FC<{
  children: React.ReactNode;
  /** localStorage key the docked width is remembered under. */
  storageKey?: string;
  /**
   * An editor nested in a page that already has columns (the health check
   * editor) docks the panel only when the layout itself is at least this wide
   * (px), and otherwise shows the bottom sheet. Omit to dock from the `lg`
   * breakpoint of the window, as the automation editor does.
   */
  dockMinWidth?: number;
}> = ({ children, storageKey, dockMinWidth }) => {
  const isOpen = useStepPanelOpen();
  const viewportDocked = useIsDocked();
  const wrapperRef = React.useRef<HTMLDivElement>(null);
  const [wrapperWidth, setWrapperWidth] = React.useState<number | undefined>();
  React.useEffect(() => {
    const element = wrapperRef.current;
    if (dockMinWidth === undefined || !element) return;
    const measure = () => setWrapperWidth(element.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [dockMinWidth]);
  const docked =
    viewportDocked &&
    (dockMinWidth === undefined || wrapperWidth === undefined || wrapperWidth >= dockMinWidth);
  const [snap, setSnap] = React.useState<number>(SHEET_DEFAULT_SNAP);
  // Height share while the sheet handle is being dragged (snaps on release).
  const [liveShare, setLiveShare] = React.useState<number | null>(null);
  return (
    <div ref={wrapperRef} className="flex items-start gap-4">
      <div className="min-w-0 flex-1">
        {children}
        {isOpen && !docked && (
          // Room to scroll the last rows above the sheet.
          <div aria-hidden style={{ height: `${SHEET_SNAP_POINTS[snap]! * 100}dvh` }} />
        )}
      </div>
      {isOpen && (
        <StepPanelHost
          storageKey={storageKey}
          docked={docked}
          snap={snap}
          onSnapChange={(next) => {
            setLiveShare(null);
            setSnap(next);
          }}
          liveShare={liveShare ?? undefined}
          onLiveShare={(share) => setLiveShare(share ?? null)}
        />
      )}
    </div>
  );
};

const StepPanelHost: React.FC<{
  storageKey?: string;
  docked: boolean;
  snap: number;
  onSnapChange: (snap: number) => void;
  liveShare?: number;
  onLiveShare: (share?: number) => void;
}> = ({ storageKey, docked, snap, onSnapChange, liveShare, onLiveShare }) => {
  const context = useStepPanelContext();
  const { stack, crumbs, close, setFrameNode } = context;
  const { isLowPower } = usePerformance();
  const top = stack.length - 1;
  const hostRef = React.useRef<HTMLElement>(null);

  const [width, setWidth] = React.useState(() =>
    loadPanelWidth({ storage: widthStorage(), viewportWidth: viewportWidth(), storageKey }),
  );
  const commitWidth = React.useCallback((next: number) => {
    setWidth(next);
    savePanelWidth({ storage: widthStorage(), width: next, storageKey });
  }, [storageKey]);

  // Escape closes the level on top (focus returns to its row). Left alone
  // while a combobox list is open or inside a code editor, which use Escape.
  React.useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target as Element | null;
      if (
        target?.closest?.('[role="combobox"][aria-expanded="true"]') ||
        target?.closest?.(".monaco-editor")
      ) {
        return;
      }
      event.preventDefault();
      close({ depth: Math.max(0, stack.length - 1) });
    };
    host.addEventListener("keydown", onKeyDown);
    return () => host.removeEventListener("keydown", onKeyDown);
  }, [close, stack.length]);

  // Move focus into the panel when a new level opens, so Escape and Tab work
  // from there.
  const topItemId = stack[top]?.itemId;
  React.useEffect(() => {
    if (topItemId) hostRef.current?.focus({ preventScroll: true });
  }, [topItemId]);

  // Stable per-depth callback refs (a new function per render would detach
  // and re-attach every frame).
  const frameRefs = React.useRef(new Map<number, (node: HTMLElement | null) => void>());
  const frameRef = (depth: number) => {
    let ref = frameRefs.current.get(depth);
    if (!ref) {
      ref = (node) => setFrameNode(depth, node);
      frameRefs.current.set(depth, ref);
    }
    return ref;
  };

  const current = crumbs[top]?.itemId === topItemId ? crumbs[top] : undefined;
  const trail = stack.map((frame, depth) =>
    crumbs[depth]?.itemId === frame.itemId ? crumbs[depth] : undefined,
  );

  return (
    <aside
      ref={hostRef}
      tabIndex={-1}
      data-nav-ok="step panel, not navigation"
      aria-label={current ? `Edit ${current.title}` : "Edit step"}
      data-testid="step-panel"
      data-presentation={docked ? "docked" : "sheet"}
      className={cn(
        "flex flex-col border border-border bg-card text-foreground shadow-float outline-none",
        // shell-sticky-ok: docked only from lg, where <main> scrolls (offset 0)
        docked
          ? "sticky top-4 h-[calc(100dvh-6rem)] shrink-0 rounded-lg"
          : "fixed inset-x-0 bottom-0 z-40 rounded-t-lg pb-[env(safe-area-inset-bottom)] [--shell-top-offset:0px]",
        !isLowPower &&
          (docked
            ? "animate-in fade-in-0 slide-in-from-right-4 duration-200"
            : "animate-in slide-in-from-bottom duration-200"),
      )}
      style={
        docked
          ? { width }
          : { height: `${(liveShare ?? SHEET_SNAP_POINTS[snap]!) * 100}dvh` }
      }
    >
      {/* One persistent tree for both presentations: only this handle slot
          and the classes above change across the lg breakpoint, so the
          frames (the portal targets) and every editor body inside them stay
          mounted with their local state when the window is resized. */}
      {docked && (
        <WidthHandle width={width} onWidthChange={setWidth} onCommit={commitWidth} />
      )}
      {!docked && (
        <SheetHandle snap={snap} onSnapChange={onSnapChange} onLiveShare={onLiveShare} />
      )}

      <header className="flex shrink-0 items-start gap-2 border-b border-border px-4 py-3">
        {top > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0"
            aria-label="Back"
            onClick={() => close({ depth: top })}
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
        )}
        <div className="min-w-0 flex-1">
          {top > 0 && (
            <nav aria-label="Breadcrumb" data-nav-ok="breadcrumb trail" className="mb-0.5">
              <ol className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                {trail.map((crumb, depth) => (
                  <React.Fragment key={depth}>
                    {crumb?.via && (
                      <li className="flex items-center gap-1">
                        <span>{crumb.via}</span>
                        <ChevronRight className="h-3 w-3" aria-hidden />
                      </li>
                    )}
                    <li className="flex min-w-0 items-center gap-1">
                      {depth < top ? (
                        <>
                          <button
                            type="button"
                            className={cn("max-w-[12rem] truncate rounded-sm hover:text-foreground hover:underline", focusRing, touchTarget)}
                            onClick={() => close({ depth: depth + 1 })}
                          >
                            {crumb?.title ?? "Item"}
                          </button>
                          <ChevronRight className="h-3 w-3 shrink-0" aria-hidden />
                        </>
                      ) : (
                        <span aria-current="page" className="truncate font-medium text-foreground">
                          {crumb?.title ?? "Item"}
                        </span>
                      )}
                    </li>
                  </React.Fragment>
                ))}
              </ol>
            </nav>
          )}
          <h2 className="truncate text-base font-semibold">{current?.title ?? ""}</h2>
          {current?.description && (
            <p className="truncate text-xs text-muted-foreground">{current.description}</p>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          aria-label="Close editor"
          onClick={() => close({ depth: 0 })}
        >
          <X className="h-4 w-4" />
        </Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {stack.map((frame, depth) => (
          <div
            key={`${depth}:${frame.itemId}`}
            ref={frameRef(depth)}
            hidden={depth !== top}
            data-panel-depth={depth}
          />
        ))}
      </div>
    </aside>
  );
};

/** The draggable, keyboard-resizable left edge of the docked panel. */
const WidthHandle: React.FC<{
  width: number;
  onWidthChange: (width: number) => void;
  onCommit: (width: number) => void;
}> = ({ width, onWidthChange, onCommit }) => {
  const dragRef = React.useRef<{
    startX: number;
    startWidth: number;
    last: number;
  } | null>(null);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize editor panel"
      aria-valuemin={PANEL_MIN_WIDTH}
      aria-valuemax={maxPanelWidth({ viewportWidth: viewportWidth() })}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize. Arrow keys resize too."
      className="absolute inset-y-0 -left-1.5 z-10 w-3 cursor-col-resize touch-none rounded outline-none after:absolute after:inset-y-4 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:rounded after:bg-transparent hover:after:bg-primary/60 focus-visible:after:bg-primary"
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragRef.current = { startX: event.clientX, startWidth: width, last: width };
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current;
        if (!drag) return;
        drag.last = dragResize({
          startX: drag.startX,
          startWidth: drag.startWidth,
          x: event.clientX,
          viewportWidth: viewportWidth(),
        });
        onWidthChange(drag.last);
      }}
      onPointerUp={() => {
        const drag = dragRef.current;
        dragRef.current = null;
        if (drag) onCommit(drag.last);
      }}
      onPointerCancel={() => {
        dragRef.current = null;
      }}
      onDoubleClick={() => onCommit(PANEL_DEFAULT_WIDTH)}
      onKeyDown={(event) => {
        const next = keyboardResize({
          key: event.key,
          shiftKey: event.shiftKey,
          width,
          viewportWidth: viewportWidth(),
        });
        if (next === undefined) return;
        event.preventDefault();
        onCommit(next);
      }}
    />
  );
};

const viewportHeight = (): number =>
  typeof globalThis.innerHeight === "number" && globalThis.innerHeight > 0
    ? globalThis.innerHeight
    : 800;

const clampShare = (share: number): number =>
  Math.min(SHEET_SNAP_POINTS.at(-1)!, Math.max(0.2, share));

/** The grab bar of the bottom sheet: drag to resize, snaps on release. */
const SheetHandle: React.FC<{
  snap: number;
  onSnapChange: (snap: number) => void;
  onLiveShare: (share?: number) => void;
}> = ({ snap, onSnapChange, onLiveShare }) => {
  const dragRef = React.useRef<{ startY: number; startShare: number } | null>(null);
  return (
    <div
      role="slider"
      aria-label="Editor height"
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={SHEET_SNAP_POINTS.length - 1}
      aria-valuenow={snap}
      aria-valuetext={`${Math.round(SHEET_SNAP_POINTS[snap]! * 100)}% of the screen`}
      tabIndex={0}
      className="flex shrink-0 cursor-row-resize touch-none justify-center rounded-t-lg py-2 outline-none focus-visible:ring-2 focus-visible:ring-primary"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        dragRef.current = { startY: event.clientY, startShare: SHEET_SNAP_POINTS[snap]! };
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current;
        if (!drag) return;
        onLiveShare(
          clampShare(drag.startShare + (drag.startY - event.clientY) / viewportHeight()),
        );
      }}
      onPointerUp={(event) => {
        const drag = dragRef.current;
        dragRef.current = null;
        if (!drag) return;
        const share = drag.startShare + (drag.startY - event.clientY) / viewportHeight();
        onSnapChange(nearestSnapIndex({ share }));
      }}
      onPointerCancel={() => {
        dragRef.current = null;
        onLiveShare();
      }}
      onKeyDown={(event) => {
        const next = keyboardSnap({ key: event.key, index: snap });
        if (next === undefined) return;
        event.preventDefault();
        onSnapChange(next);
      }}
    >
      <span className="h-1.5 w-10 rounded bg-muted-foreground/40" />
    </div>
  );
};
