import React, { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigationType, useSearchParams } from "react-router";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { PUBLIC_GATE } from "@checkstack/common";
import {
  ExtensionComponent,
  ShellRightPanelSlot,
  accessApiRef,
  resolveMobilePresentation,
  useApi,
  useSlotExtensions,
  useText,
  type SlotExtensionEntry,
} from "@checkstack/frontend-api";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  cn,
  focusRing,
  useIsMobile,
  useMediaQuery,
} from "@checkstack/ui";
import {
  PANEL_PARAM,
  closePanelParams,
  matchesShortcut,
  panelParamsToCarry,
  pickPanelParams,
  togglePanelParams,
  withPanelParams,
  BOTTOM_DOCK_CLASS,
  BOTTOM_DOCK_HEIGHT_VAR,
  DOCKED_PANEL_CLASS,
  resolvePanelPresentation,
} from "./right-panel.logic";

type PanelEntry = SlotExtensionEntry<typeof ShellRightPanelSlot>;

/**
 * Whether the user may use a panel: it declares no `gate`, or the user passes
 * it (resolved through the AccessApi; false while that is loading).
 */
export function usePanelAllowed({ panel }: { panel: PanelEntry }): boolean {
  const accessApi = useApi(accessApiRef);
  const { allowed, loading } = accessApi.useGateAccess(
    panel.metadata?.gate ?? PUBLIC_GATE,
  );
  return allowed && !loading;
}

/** The registered right-hand panels and which one is open. */
export function useRightPanels(): {
  panels: readonly SlotExtensionEntry<typeof ShellRightPanelSlot>[];
  openId: string | undefined;
  toggle: (id: string) => void;
  close: () => void;
} {
  const panels = useSlotExtensions(ShellRightPanelSlot);
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  // The panel params of the last URL with an open panel: the panel stays open
  // across navigation until it is closed (see `panelParamsToCarry`).
  const [open, setOpen] = useState<string | undefined>();
  const carried = panelParamsToCarry({ params, navigationType, open });
  const requested =
    params.get(PANEL_PARAM) ??
    (carried === undefined
      ? undefined
      : (new URLSearchParams(carried).get(PANEL_PARAM) ?? undefined));
  const openPanel = panels.find((panel) => panel.metadata?.id === requested);
  const openId = openPanel ? requested : undefined;
  const keepParams = openPanel?.metadata?.keepParams;

  // Mirrors the URL's open panel into state after each navigation, so the
  // NEXT navigation can carry it. The URL stays the source of truth.
  // eslint-disable-next-line checkstack/no-state-seed-in-effect -- mirrors the URL (the source of truth) into state after each navigation; not a form seed.
  useEffect(() => {
    if (carried !== undefined) {
      // Put the panel back on the new page (the render above already shows it).
      setParams((prev) => withPanelParams({ params: prev, carried }), {
        replace: true,
      });
      return;
    }
    setOpen(pickPanelParams({ params, keepParams }));
    // `location.key` changes on every navigation, `params` when the query does.
  }, [location.key, params, carried, keepParams, setParams]);

  const toggle = useCallback(
    (id: string) => {
      setOpen(undefined);
      setParams((prev) => togglePanelParams({ params: prev, id }), {
        replace: true,
      });
    },
    [setParams],
  );
  const close = useCallback(() => {
    setOpen(undefined);
    setParams((prev) => closePanelParams({ params: prev, keepParams }), {
      replace: true,
    });
  }, [setParams, keepParams]);
  return { panels, openId, toggle, close };
}

/** Registers one panel's keyboard shortcut while the user may use it. */
function PanelShortcut({
  panel,
  toggle,
}: {
  panel: PanelEntry;
  toggle: (id: string) => void;
}): null {
  const allowed = usePanelAllowed({ panel });
  const id = panel.metadata?.id;
  const shortcut = panel.metadata?.shortcut;
  useEffect(() => {
    if (!allowed || id === undefined || shortcut === undefined) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!matchesShortcut({ shortcut, event })) return;
      event.preventDefault();
      toggle(id);
    };
    globalThis.addEventListener("keydown", onKeyDown);
    return () => globalThis.removeEventListener("keydown", onKeyDown);
  }, [allowed, id, shortcut, toggle]);
  return null;
}

/** Registers each panel's keyboard shortcut (e.g. `mod+j`). */
export function RightPanelShortcuts({
  panels,
  toggle,
}: Pick<
  ReturnType<typeof useRightPanels>,
  "panels" | "toggle"
>): React.ReactElement {
  return (
    <>
      {panels.map((panel) => (
        <PanelShortcut
          key={panel.id}
          panel={panel}
          toggle={toggle}
        />
      ))}
    </>
  );
}

/**
 * The open right-hand panel (ShellRightPanelSlot): docked beside the page
 * from `md` up, a sheet over the page on narrow screens. Renders nothing while
 * no panel is open or the user may not use it.
 */
export function RightPanel({
  panels,
  openId,
  close,
}: Pick<
  ReturnType<typeof useRightPanels>,
  "panels" | "openId" | "close"
>): React.ReactElement | null {
  const panel = panels.find((candidate) => candidate.metadata?.id === openId);
  if (!panel) return null;
  return <OpenPanel key={panel.id} panel={panel} close={close} />;
}

/** Below Tailwind's `lg` (1024px): where the sidebar is no longer beside a wide page. */
const NARROW_QUERY = "(max-width: 1023px)";

/**
 * Publishes the dock's height as `--shell-bottom-dock` on the document root
 * (the shell root pads its bottom by it), so the end of the page is never
 * hidden behind the dock. Removed again when the dock goes away.
 */
function useDockHeightVariable({
  element,
}: {
  element: HTMLElement | null;
}): void {
  useEffect(() => {
    if (!element) return;
    const root = document.documentElement;
    const publish = (): void => {
      root.style.setProperty(
        BOTTOM_DOCK_HEIGHT_VAR,
        `${element.getBoundingClientRect().height}px`,
      );
    };
    publish();
    if (typeof ResizeObserver === "undefined") {
      return () => root.style.removeProperty(BOTTOM_DOCK_HEIGHT_VAR);
    }
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty(BOTTOM_DOCK_HEIGHT_VAR);
    };
  }, [element]);
}

/**
 * A panel docked to the bottom edge on a narrow screen: non-modal (no
 * backdrop, no focus trap, the page above keeps scrolling and clicking), an
 * opaque card, a landmark rather than a dialog. The header collapses it to one
 * compact row the panel fills itself (it stays mounted, its state survives).
 */
function BottomDock({
  label,
  collapsed,
  onCollapsedChange,
  close,
  children,
}: {
  label: string | undefined;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  close: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  const [element, setElement] = useState<HTMLElement | null>(null);
  useDockHeightVariable({ element });
  const name = label ?? "panel";
  const bodyId = React.useId();
  return (
    <aside
      ref={setElement}
      aria-label={label}
      data-testid="right-panel-dock"
      data-collapsed={collapsed ? "true" : "false"}
      data-nav-ok="right-hand tool panel, not navigation"
      className={BOTTOM_DOCK_CLASS}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
        <h2 className="truncate text-sm font-bold text-foreground">{label}</h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onCollapsedChange(!collapsed)}
            aria-expanded={!collapsed}
            aria-controls={bodyId}
            aria-label={`${collapsed ? "Expand" : "Collapse"} ${name}`}
            data-testid="right-panel-dock-toggle"
            className={cn(
              "flex size-8 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground",
              focusRing,
            )}
          >
            {collapsed ? (
              <ChevronUp className="size-4" aria-hidden />
            ) : (
              <ChevronDown className="size-4" aria-hidden />
            )}
          </button>
          <button
            type="button"
            onClick={close}
            aria-label={`Close ${name}`}
            className={cn(
              "flex size-8 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground",
              focusRing,
            )}
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      </div>
      <div id={bodyId} className="min-h-0 flex-1 overflow-y-auto">
        {children}
      </div>
    </aside>
  );
}

function OpenPanel({
  panel,
  close,
}: {
  panel: PanelEntry;
  close: () => void;
}): React.ReactElement | null {
  const allowed = usePanelAllowed({ panel });
  const isMobile = useIsMobile();
  const isNarrow = useMediaQuery({ query: NARROW_QUERY, fallback: false });
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const t = useText();
  if (!allowed) return null;
  const label =
    panel.metadata?.label === undefined ? undefined : t(panel.metadata.label);
  const presentation = resolvePanelPresentation({
    mobilePresentation: resolveMobilePresentation({ metadata: panel.metadata }),
    isMobile,
    isNarrow,
  });
  const collapsed = presentation === "bottom-dock" && dockCollapsed;
  const body = (
    <ExtensionComponent
      extension={panel}
      context={{
        onClose: close,
        presentation,
        collapsed,
        setCollapsed: setDockCollapsed,
      }}
    />
  );

  if (presentation === "bottom-dock") {
    return (
      <BottomDock
        label={label}
        collapsed={collapsed}
        onCollapsedChange={setDockCollapsed}
        close={close}
      >
        {body}
      </BottomDock>
    );
  }

  if (presentation === "sheet") {
    return (
      <Sheet
        open
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <SheetContent className="flex w-full max-w-full flex-col p-0 sm:max-w-md">
          <SheetHeader className="border-b border-border px-4 py-3">
            <SheetTitle className="text-base">{label}</SheetTitle>
            <SheetDescription className="sr-only">
              {label} panel
            </SheetDescription>
          </SheetHeader>
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
            {body}
          </div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <aside
      aria-label={label}
      data-nav-ok="right-hand tool panel, not navigation"
      className={DOCKED_PANEL_CLASS}
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <h2 className="text-sm font-bold text-foreground">{label}</h2>
        <button
          type="button"
          onClick={close}
          aria-label={`Close ${label ?? "panel"}`}
          className={cn(
            "rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground",
            focusRing,
          )}
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
    </aside>
  );
}
