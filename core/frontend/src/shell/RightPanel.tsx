import React, { useCallback, useEffect } from "react";
import { useSearchParams } from "react-router";
import { X } from "lucide-react";
import {
  ExtensionComponent,
  ShellRightPanelSlot,
  useSlotExtensions,
  type SlotExtensionEntry,
} from "@checkstack/frontend-api";
import { cn, focusRing } from "@checkstack/ui";
import {
  PANEL_PARAM,
  closePanelParams,
  matchesShortcut,
  togglePanelParams,
} from "./right-panel.logic";

/** The registered right-hand panels and which one is open. */
export function useRightPanels(): {
  panels: readonly SlotExtensionEntry<typeof ShellRightPanelSlot>[];
  openId: string | undefined;
  toggle: (id: string) => void;
  close: () => void;
} {
  const panels = useSlotExtensions(ShellRightPanelSlot);
  const [params, setParams] = useSearchParams();
  const requested = params.get(PANEL_PARAM) ?? undefined;
  const openId = panels.some((panel) => panel.metadata?.id === requested)
    ? requested
    : undefined;
  const toggle = useCallback(
    (id: string) =>
      setParams((prev) => togglePanelParams({ params: prev, id }), {
        replace: true,
      }),
    [setParams],
  );
  const close = useCallback(
    () =>
      setParams((prev) => closePanelParams({ params: prev }), {
        replace: true,
      }),
    [setParams],
  );
  return { panels, openId, toggle, close };
}

/** Registers each panel's keyboard shortcut (e.g. `mod+j`). */
export function RightPanelShortcuts({
  panels,
  toggle,
}: Pick<ReturnType<typeof useRightPanels>, "panels" | "toggle">): null {
  useEffect(() => {
    const shortcuts = panels.flatMap((panel) =>
      panel.metadata?.shortcut
        ? [{ id: panel.metadata.id, shortcut: panel.metadata.shortcut }]
        : [],
    );
    if (shortcuts.length === 0) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const hit = shortcuts.find(({ shortcut }) =>
        matchesShortcut({ shortcut, event }),
      );
      if (!hit) return;
      event.preventDefault();
      toggle(hit.id);
    };
    globalThis.addEventListener("keydown", onKeyDown);
    return () => globalThis.removeEventListener("keydown", onKeyDown);
  }, [panels, toggle]);
  return null;
}

/**
 * The open right-hand panel (ShellRightPanelSlot), docked beside the page.
 * Renders nothing while no panel is open.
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
  return (
    <aside
      aria-label={panel.metadata?.label}
      className="hidden w-[380px] shrink-0 flex-col border-l border-border bg-surface md:flex"
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <h2 className="text-sm font-bold text-foreground">
          {panel.metadata?.label}
        </h2>
        <button
          type="button"
          onClick={close}
          aria-label={`Close ${panel.metadata?.label ?? "panel"}`}
          className={cn(
            "rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground",
            focusRing,
          )}
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ExtensionComponent extension={panel} context={{ onClose: close }} />
      </div>
    </aside>
  );
}
