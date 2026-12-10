import React, { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigationType, useSearchParams } from "react-router";
import { X } from "lucide-react";
import { PUBLIC_GATE } from "@checkstack/common";
import {
  ExtensionComponent,
  ShellRightPanelSlot,
  accessApiRef,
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
} from "@checkstack/ui";
import {
  PANEL_PARAM,
  closePanelParams,
  matchesShortcut,
  panelParamsToCarry,
  pickPanelParams,
  togglePanelParams,
  withPanelParams,
  DOCKED_PANEL_CLASS,
} from "./right-panel.logic";

type PanelEntry = SlotExtensionEntry<typeof ShellRightPanelSlot>;

const accessApiKeys = new WeakMap<object, number>();
let nextAccessApiKey = 0;

/**
 * A stable number per AccessApi instance. The shell mounts before the auth
 * plugin registers, so the AccessApi starts as a hook-free stub and is later
 * replaced by the real one (which calls hooks). Components that call
 * `useGateAccess` must remount when that happens, or React sees a different
 * hook count and the whole shell crashes. Use this in their `key`.
 */
export function useAccessApiKey(): number {
  return accessApiKeyFor({ accessApi: useApi(accessApiRef) });
}

/** The stable key of one AccessApi instance (see `useAccessApiKey`). */
export function accessApiKeyFor({ accessApi }: { accessApi: object }): number {
  let key = accessApiKeys.get(accessApi);
  if (key === undefined) {
    key = nextAccessApiKey++;
    accessApiKeys.set(accessApi, key);
  }
  return key;
}

/**
 * Whether the user may use a panel: it declares no `accessRule`, or the user
 * holds it (resolved through the AccessApi; false while that is loading).
 */
export function usePanelAllowed({ panel }: { panel: PanelEntry }): boolean {
  const accessApi = useApi(accessApiRef);
  const rule = panel.metadata?.accessRule;
  const { allowed, loading } = accessApi.useGateAccess(
    rule === undefined ? PUBLIC_GATE : { anyRule: [rule] },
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
  const apiKey = useAccessApiKey();
  return (
    <>
      {panels.map((panel) => (
        <PanelShortcut
          key={`${panel.id}:${apiKey}`}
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
  const apiKey = useAccessApiKey();
  const panel = panels.find((candidate) => candidate.metadata?.id === openId);
  if (!panel) return null;
  return <OpenPanel key={`${panel.id}:${apiKey}`} panel={panel} close={close} />;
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
  const t = useText();
  if (!allowed) return null;
  const label =
    panel.metadata?.label === undefined ? undefined : t(panel.metadata.label);
  const body = (
    <ExtensionComponent extension={panel} context={{ onClose: close }} />
  );

  if (isMobile) {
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
